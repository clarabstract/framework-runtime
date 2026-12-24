import { Given, Then, When } from '@cucumber/cucumber';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { FrameworkWorld } from '../../support/world.ts';
import { asked, keptUnseen, PLANNED_SECRET, type KeptUnseen } from '../../support/deploy/asked.ts';
import { needsRealAccounts, READ_SECRET, setUpDeployment, type Deployment } from '../../support/deploy/deployment.ts';
import { assertNotInFolder, assertNotInText, type Known } from '../../support/deploy/secret-search.ts';
import { uuidOf } from '../../support/world.ts';

const long = { timeout: 180_000 };
const PRIVATE_KEY = /-----BEGIN [A-Z ]*PRIVATE KEY|"(d|dp|dq|qi)"\s*:\s*"[\w-]{20,}"/;

/** The password of the role that owns the tables, as Neon gives it. */
async function migrationPassword(d: Deployment): Promise<string> {
  const { neon, environment } = d.w;
  const url = new URL(`https://console.neon.tech/api/v2/projects/${neon.projects[0].id}/branches/br/roles/tables_owner/reveal_password`);
  return (await (await neon.fetch(url, 'GET', new Headers({ authorization: `Bearer ${environment.NEON_API_KEY}` }))).json()).password;
}

async function databaseCredentials(d: Deployment): Promise<Known> {
  const pooled = d.w.secret('database-url');
  const direct = d.w.secret('direct-database-url');
  return { "the service's pooled address": pooled, "the service's direct address": direct, "the service's password": new URL(pooled).password, 'the migration password': await migrationPassword(d) };
}

function appSecrets(d: Deployment): Known {
  const { auth0, environment } = d.w;
  const ofApps = auth0.clients.filter((c: any) => c.client_secret).map((c: any) => [`the secret of ${c.name}`, c.client_secret]);
  return { "the script's secret": d.scriptCredential().client_secret, "the Google client's secret": environment.GOOGLE_SIGN_IN_CLIENT_SECRET, ...Object.fromEntries(ofApps) };
}

const managementTokens = (d: Deployment): Known => Object.fromEntries(d.management.given.map((token, i) => [`management token ${i + 1}`, token]));

Given('a service set up by the setup', long, async function (this: FrameworkWorld) {
  await setUpDeployment(this);
});

When('someone reads {}', function (this: FrameworkWorld, place: string) {
  assert.ok(['the state folder', "the run's printed output", "the stub's Action code"].includes(place), place);
  this.data.place = place;
});

/**
 * Looks where the case says. The state is the fake OpenTofu's, so the state folder's cases also look in the real one's
 * plan, and give the attributes that would be in a real state with a value the plan doesn't show.
 */
async function assertPlaceLacks(world: FrameworkWorld, known: Known): Promise<KeptUnseen[]> {
  const d: Deployment = world.data.deploy;
  if (world.data.place === "the run's printed output") {
    assertNotInText('the output', d.printed.join('\n'), known);
    return [];
  }
  assertNotInFolder(d.w.stateDir, known);
  const roots = ['auth0', 'neon', 'google', 'cloud-run'] as const;
  const plans = await Promise.all(roots.map((root) => asked(d, root)));
  for (const [i, root] of roots.entries()) {
    assertNotInText(`the plan for ${root}`, plans[i]!.text, root === 'auth0' ? { ...known, "the script's secret as planned": PLANNED_SECRET } : known);
  }
  return roots.flatMap((root, i) => keptUnseen(d, root, plans[i]!));
}

/** What the provider says of each attribute it would keep unseen. Any other than these has to be looked at first. */
const UNSEEN: Record<string, RegExp> = {
  'auth0_client_credentials.client_secret': /need to add either `read:client_keys` or `read:client_credentials` scope[^.]*\. Otherwise, the attribute will contain an empty string/,
  'auth0_client.signing_keys': /^List containing a map of the public cert of the signing key and the public cert of the signing key in PKCS7\.$/,
  'auth0_resource_server.signing_secret': /^Secret used to sign tokens when using symmetric algorithms \(HS256\)\.$/,
};

function assertUnseenIsKnown(unseen: KeptUnseen[]): void {
  assert.deepEqual(unseen.map((a) => a.name).sort(), Object.keys(UNSEEN).sort());
  for (const { name, description } of unseen) assert.match(description, UNSEEN[name]!, name);
}

Then('it holds no database password or address with one', long, async function (this: FrameworkWorld) {
  const unseen = await assertPlaceLacks(this, await databaseCredentials(this.data.deploy));
  // None of what a real state would keep unseen is the database's: Neon's provider has no attribute for a password.
  if (this.data.place === 'the state folder') assertUnseenIsKnown(unseen);
});

Then('it holds no app secret or private key', long, async function (this: FrameworkWorld) {
  const d: Deployment = this.data.deploy;
  const unseen = await assertPlaceLacks(this, appSecrets(d));
  assert.match('-----BEGIN RSA PRIVATE KEY-----', PRIVATE_KEY);
  for (const file of fs.readdirSync(d.w.stateDir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile())) {
    assert.doesNotMatch(fs.readFileSync(`${file.parentPath}/${file.name}`, 'utf8'), PRIVATE_KEY, file.name);
  }
  // By the provider's own words, an app's secret stays empty in the state unless the setup's own Auth0 app may read
  // secrets, and the setup refuses to run with one that may; the signing keys are only the public halves.
  assertUnseenIsKnown(unseen);
  const { auth0 } = d.w;
  const allowed = [...auth0.scopes];
  for (const scope of ['read:client_keys', 'read:client_credentials']) {
    assert.ok(!allowed.includes(scope));
    auth0.scopes = [...allowed, scope];
    const run = await d.setup();
    assert.notEqual(run.code, 0, `the setup ran with ${scope}`);
    assert.match(run.err, new RegExp(scope));
  }
  auth0.scopes = allowed;
  const [api] = (await asked(d, 'auth0')).all('auth0_resource_server');
  assert.equal(api!.asked.signing_alg, 'RS256');
  return needsRealAccounts(this, "a real state file has to show whether Auth0 gives auth0_resource_server.signing_secret for an API that signs with RS256; the provider keeps whatever it gives. auth0_client_credentials.client_secret and auth0_client.signing_keys are settled by the provider's schema");
});

Then('it holds no Auth0 Management API token', long, async function (this: FrameworkWorld) {
  assertUnseenIsKnown(await assertPlaceLacks(this, managementTokens(this.data.deploy)));
});

Then('it holds no Neon API key', long, async function (this: FrameworkWorld) {
  assertUnseenIsKnown(await assertPlaceLacks(this, { 'the Neon key': this.data.deploy.w.environment.NEON_API_KEY }));
});

Then("it holds no owner's user ID or the wire IDs", long, async function (this: FrameworkWorld) {
  const d: Deployment = this.data.deploy;
  const { OWNER, IDS } = d.names;
  const known: Known = { "the owner's Auth0 user": OWNER, "the owner's Google account": OWNER.split('|')[1]! };
  for (const [name, id] of Object.entries(IDS)) Object.assign(known, { [`the ${name} ID`]: id, [`the ${name} ID as a UUID`]: uuidOf(id) });
  const plan = await asked(d, 'auth0');
  for (const { name, code } of d.w.auth0.actions) assertNotInText(`the code of ${name}`, code, known);
  for (const { address, asked: action } of plan.all('auth0_action')) assertNotInText(`the planned code of ${address}`, action.code, known);
  assert.equal(plan.all('auth0_action').length, 2);
});

// The setup is handed an app's ID and secret and gets a Management API token of its own with them, so what the owner
// is asked for again is that secret, and what is fresh is the token Auth0 gives for it.
Given("the owner's Management API token from yesterday's run", long, async function (this: FrameworkWorld) {
  const d = await setUpDeployment(this);
  this.data.yesterday = [...d.management.given];
  assert.ok(this.data.yesterday.length > 0, "yesterday's run got no token");
});

When('the owner runs the setup today', long, async function (this: FrameworkWorld) {
  const d: Deployment = this.data.deploy;
  const { AUTH0_CLIENT_SECRET, ...rest } = d.w.environment;
  d.w.environment = rest;
  this.data.unasked = await d.setup();
  d.w.environment = { ...rest, AUTH0_CLIENT_SECRET };
  d.management.given.length = d.management.used.length = 0;
  this.data.run = await d.setup();
});

Then('it asks for a fresh one', function (this: FrameworkWorld) {
  const { deploy: d, unasked, run, yesterday } = this.data;
  assert.notEqual(unasked.code, 0, 'a run given no credential for Auth0 went on with something it kept');
  assert.match(unasked.err, /AUTH0_CLIENT_SECRET/);
  assert.equal(run.code, 0, run.err);
  assert.ok(d.management.given.length > 0 && d.management.used.length > 0, 'the run got no token of its own');
  for (const token of yesterday) assert.ok(!d.management.given.includes(token) && !d.management.used.includes(token), "the run used yesterday's token");
});

Then("yesterday's is nowhere in the state folder", long, function (this: FrameworkWorld) {
  const { deploy: d, yesterday } = this.data;
  assertNotInFolder(d.w.stateDir, Object.fromEntries(yesterday.map((token: string, i: number) => [`yesterday's token ${i + 1}`, token])));
});

When('the hosted service starts', long, async function (this: FrameworkWorld) {
  const d = await setUpDeployment(this);
  await d.startHosted();
});

Then('it has its database address without the owner passing it', async function (this: FrameworkWorld) {
  const d: Deployment = this.data.deploy;
  const { DATABASE_URL, DIRECT_DATABASE_URL } = d.cloudRunEnvironment();
  // It answers from the database, as the login the address names.
  const answer = await d.call((await d.scriptToken()).accessToken);
  assert.equal(answer.status, 200, answer.text);
  assert.equal(JSON.parse(answer.text).dbUser, new URL(DATABASE_URL!).username);
  // Nothing the owner wrote, set or typed has either address, or its password.
  assert.deepEqual(d.w.questions, []);
  const passed = [fs.readFileSync(d.configFile, 'utf8'), JSON.stringify(d.w.environment)].join('\n');
  assertNotInText('what the owner passed', passed, { pooled: DATABASE_URL!, direct: DIRECT_DATABASE_URL!, password: new URL(DATABASE_URL!).password });
});

When("the hosted service looks for the migration login's password", long, async function (this: FrameworkWorld) {
  const d = await setUpDeployment(this);
  const password = await migrationPassword(d);
  // Everything the service could look in: its environment, the secrets its account may read, its files and its database.
  const environment = d.cloudRunEnvironment();
  const readable = (await asked(d, 'google')).all('google_secret_manager_secret_iam_member').map((m) => m.asked);
  assert.ok(readable.every((m) => m.role === READ_SECRET));
  const secrets = readable.map((m) => d.readAsService(m.secret_id));
  const { username, password: own } = new URL(environment.DATABASE_URL!);
  const inDatabase = await d.sql(async (sql) => {
    const refused = async (query: string) => sql.unsafe(query).then((rows) => JSON.stringify(rows), (e) => `refused: ${e.code}`);
    return { passwords: await refused('select rolname, rolpassword from pg_authid'), role: await refused('set role tables_owner') };
  }, { username, password: own });
  this.data.looked = { password, texts: { environment: JSON.stringify(environment), secrets: secrets.join('\n') }, inDatabase };
});

Then("it can't read it", async function (this: FrameworkWorld) {
  const { password, texts, inDatabase } = this.data.looked;
  for (const [where, text] of Object.entries<string>(texts)) assertNotInText(where, text, { 'the migration password': password });
  // Postgres's own answer to someone who may not: insufficient_privilege.
  assert.deepEqual(inDatabase, { passwords: 'refused: 42501', role: 'refused: 42501' });
});

When('the owner looks in their own vendor accounts', function (this: FrameworkWorld) {
  const d: Deployment = this.data.deploy;
  const named = /[\w-]+-script-credential/.exec(d.printed.join('\n'))?.[0];
  assert.ok(named, 'the output never says where the credential is');
  this.data.credential = d.w.google.secrets.get(named)?.findLast((v: any) => v.state === 'ENABLED')?.value;
});

Then("they find the script's credential", long, async function (this: FrameworkWorld) {
  const d: Deployment = this.data.deploy;
  const { client_id, client_secret } = JSON.parse(this.data.credential);
  const { accessToken, refused } = await d.clientCredentials(client_id, client_secret);
  assert.ok(accessToken, `Auth0 refuses it: ${refused}`);
  assert.equal((await d.call(accessToken)).status, 200);
});

Then("the run's printed output holds no copy of it", function (this: FrameworkWorld) {
  const d: Deployment = this.data.deploy;
  assertNotInText('the output', d.printed.join('\n'), { "the script's secret": JSON.parse(this.data.credential).client_secret, 'the whole credential': this.data.credential });
});
