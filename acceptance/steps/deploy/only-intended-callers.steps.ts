import { Given, Then, When } from '@cucumber/cucumber';
import assert from 'node:assert/strict';
import type { FrameworkWorld } from '../../support/world.ts';
import { asked } from '../../support/deploy/asked.ts';
import { payloadOf, setUpDeployment, type Deployment, type Held, type Run } from '../../support/deploy/deployment.ts';

const long = { timeout: 180_000 };
const OWNERS_EMAIL = 'owner@example.com';
const PASSWORDS = 'Username-Password-Authentication';

When('the owner signs in through the chat app', long, async function (this: FrameworkWorld) {
  const d = await setUpDeployment(this);
  this.data.held = await d.signIn('chat', d.names.OWNER);
});

When('the script asks for a token with its credential', long, async function (this: FrameworkWorld) {
  this.data.held = await (await setUpDeployment(this)).scriptToken();
});

Then(/^the service accepts the token with the (CHAT|SCRIPT) role$/, long, async function (this: FrameworkWorld, role: string) {
  const { accessToken, refused } = this.data.held as Held;
  assert.ok(accessToken, `there is no token: ${refused}`);
  const answer = await this.data.deploy.call(accessToken);
  assert.equal(answer.status, 200, answer.text);
  assert.deepEqual(answer.roles, [role]);
});

Then('the token carries no CHAT role', function (this: FrameworkWorld) {
  const { accessToken } = this.data.held as Held;
  const tenants = Object.entries(payloadOf(accessToken!)).find(([name]) => name.endsWith('/tenants'))?.[1];
  assert.deepEqual(Object.values(tenants), [['SCRIPT']]);
  assert.ok(!JSON.stringify(payloadOf(accessToken!)).includes('CHAT'));
});

// Nobody else. Whether Auth0 itself refuses a stranger can't be learned from a fake tenant, so each of these goes
// both ways: the fake's answer, from the settings the setup made, and the token Auth0 would give if it refused
// nothing, with the claims the installed Actions really put in. The service has to refuse that one too.

/** What a login holds after trying both apps, and what it would hold if Auth0 let it through both. */
async function tryBothApps(d: Deployment, user: Record<string, any>, connection?: string): Promise<Held[]> {
  const held: Held[] = [];
  for (const app of ['chat', 'admin'] as const) {
    held.push(await d.signIn(app, user.user_id, connection));
    held.push({ accessToken: await d.tokenWhateverAuth0Refuses({ user, clientId: d.appId(app) }) });
  }
  return held;
}

const person = (user_id: string, email: string) => ({ user_id, email, email_verified: true, identities: [{ provider: user_id.split('|')[0], user_id: user_id.split('|')[1] }] });

/** The one connection either app is on is Google's: nobody gets to them by a password or another kind of account. */
function assertOnlyGoogle(d: Deployment): void {
  for (const app of ['chat', 'admin'] as const) {
    const on = d.w.auth0.connections.filter((c: any) => c.clients.includes(d.appId(app)));
    assert.deepEqual(on.map((c: any) => c.strategy), ['google-oauth2'], app);
  }
}

/** The API gives a token only to an app with a grant, and only the service's own apps have one. */
async function assertGrantsAreNeeded(d: Deployment): Promise<void> {
  const plan = await asked(d, 'auth0');
  const [api] = plan.all('auth0_resource_server');
  assert.deepEqual(api!.asked.subject_type_authorization, [{ client: [{ policy: 'require_client_grant' }], user: [{ policy: 'require_client_grant' }] }]);
  assert.deepEqual(plan.all('auth0_client_grant').map((g) => g.address.split(/[.[]/)[1]).sort(), ['admin', 'owner', 'script']);
  const own = ['chat', 'admin', 'script'].map((app) => d.appId(app as 'chat'));
  for (const grant of d.w.auth0.grants) assert.ok(own.includes(grant.client_id), `${grant.client_id} has a grant`);
}

When('a stranger tries to sign up', long, async function (this: FrameworkWorld) {
  const d = await setUpDeployment(this);
  assertOnlyGoogle(d);
  this.data.held = await tryBothApps(d, person('auth0|64b7f00000000000000000aa', 'stranger@example.com'), PASSWORDS);
});

When('a stranger signs in with their own social account', long, async function (this: FrameworkWorld) {
  const d = await setUpDeployment(this);
  this.data.held = [
    ...(await tryBothApps(d, person(d.names.SECOND, 'stranger@example.com'))),
    ...(await tryBothApps(d, person('facebook|10150000000000001', 'stranger@example.com'), 'facebook')),
  ];
});

When('a stranger registers a client and signs in through it', long, async function (this: FrameworkWorld) {
  const d = await setUpDeployment(this);
  const redirect = 'https://stranger.example.com/callback';
  const response: Response = await d.w.auth0.fetch(new URL('https://tenant.example.auth0.com/oidc/register'), 'POST', new Headers(), { client_name: 'mine', redirect_uris: [redirect] });
  assert.notEqual(Math.floor(response.status / 100), 2, 'the tenant lets anyone register an app');
  await assertGrantsAreNeeded(d);
  // Had the tenant registered it after all.
  d.w.auth0.clients.push({ client_id: 'tpc_stranger', name: 'mine', is_first_party: false, callbacks: [redirect] });
  const user = person(d.names.SECOND, 'stranger@example.com');
  this.data.held = [
    await d.signInWith('tpc_stranger', redirect, d.names.SECOND),
    { accessToken: await d.tokenWhateverAuth0Refuses({ user, clientId: 'tpc_stranger' }) },
  ];
});

When("a stranger signs in with a social account using the owner's email", long, async function (this: FrameworkWorld) {
  const d = await setUpDeployment(this);
  this.data.held = [
    ...(await tryBothApps(d, person('google-oauth2|300000000000000000003', OWNERS_EMAIL))),
    ...(await tryBothApps(d, person('facebook|10150000000000002', OWNERS_EMAIL), 'facebook')),
  ];
});

When('another app in the tenant asks for a token for the service', long, async function (this: FrameworkWorld) {
  const d = await setUpDeployment(this);
  await assertGrantsAreNeeded(d);
  const [client_id, client_secret] = ['cli_another_app', 'another-app-secret-0123456789'];
  d.w.auth0.clients.push({ client_id, client_secret, name: 'another app', is_first_party: true, app_type: 'non_interactive', grant_types: ['client_credentials'] });
  this.data.held = [await d.clientCredentials(client_id, client_secret), { accessToken: await d.tokenWhateverAuth0Refuses({ clientId: client_id }) }];
});

Then('every call the service gets with what they hold is refused', long, async function (this: FrameworkWorld) {
  const d: Deployment = this.data.deploy;
  // The calls are ones the service answers for its owner.
  const owner = await d.statuses((await d.signIn('chat', d.names.OWNER)).accessToken);
  for (const [call, status] of Object.entries(owner)) assert.equal(status, 200, `${call} for the owner`);
  const tokens = [undefined, ...(this.data.held as Held[]).map((h) => h.accessToken).filter((t) => t !== undefined)];
  assert.ok(tokens.length > 1);
  for (const token of tokens) {
    for (const [call, status] of Object.entries(await d.statuses(token))) assert.equal(status, 401, `${call} with ${token ? JSON.stringify(payloadOf(token)) : 'nothing'}`);
  }
});

When('someone signs in through the chat app or on the admin page', long, async function (this: FrameworkWorld) {
  await setUpDeployment(this);
});

When(/^they use (the owner's Google account|another Google account|a password account made with the owner's email)$/, long, async function (this: FrameworkWorld, login: string) {
  const d: Deployment = this.data.deploy;
  if (login === "the owner's Google account") {
    this.data.signIns = { chat: await d.signIn('chat', d.names.OWNER), admin: await d.signIn('admin', d.names.OWNER) };
  } else if (login === 'another Google account') {
    this.data.held = await tryBothApps(d, person(d.names.SECOND, 'another@example.com'));
  } else {
    assertOnlyGoogle(d);
    this.data.held = await tryBothApps(d, person('auth0|64b7f00000000000000000bb', OWNERS_EMAIL), PASSWORDS);
  }
});

/** In as the owner: with CHAT in the chat app, and with every role on the admin page. */
async function assertIsOwner(d: Deployment, signIns: { chat: Held; admin: Held }): Promise<void> {
  for (const [app, roles] of [['chat', ['CHAT']], ['admin', d.plan.roles]] as const) {
    assert.ok(signIns[app].accessToken, `${app}: ${signIns[app].refused}`);
    const answer = await d.call(signIns[app].accessToken);
    assert.equal(answer.status, 200, `${app}: ${answer.text}`);
    assert.deepEqual(answer.roles, roles, app);
    assert.equal(answer.userId, d.names.IDS.user);
  }
}

async function assertNoneAccepted(d: Deployment, held: Held[]): Promise<void> {
  for (const { accessToken } of held) {
    if (accessToken !== undefined) assert.equal((await d.call(accessToken)).status, 401, JSON.stringify(payloadOf(accessToken)));
  }
}

Then('the service accepts their token', long, async function (this: FrameworkWorld) {
  await assertIsOwner(this.data.deploy, this.data.signIns);
});

Then('they get no token the service accepts', long, async function (this: FrameworkWorld) {
  assert.ok(this.data.held.some((h: Held) => h.accessToken !== undefined));
  await assertNoneAccepted(this.data.deploy, this.data.held);
});

Given("the service's settings now name a different Google account", long, async function (this: FrameworkWorld) {
  const d = await setUpDeployment(this);
  this.data.old = await d.signIn('chat', d.names.OWNER);
  assert.equal((await d.call(this.data.old.accessToken)).status, 200);
  d.configure({ 'owner.google-account-id': d.names.SECOND.split('|')[1] });
});

When('the setup has run again', long, async function (this: FrameworkWorld) {
  const d: Deployment = this.data.deploy;
  await d.setUp();
  await d.startHosted();
});

Then('that account gets in as the owner, on the admin page too', long, async function (this: FrameworkWorld) {
  const d: Deployment = this.data.deploy;
  await assertIsOwner(d, { chat: await d.signIn('chat', d.names.SECOND), admin: await d.signIn('admin', d.names.SECOND) });
});

Then('the account named before gets no new token the service accepts', long, async function (this: FrameworkWorld) {
  const d: Deployment = this.data.deploy;
  await assertNoneAccepted(d, [...(await tryBothApps(d, person(d.names.OWNER, OWNERS_EMAIL))), await d.refresh(this.data.old.refreshToken)]);
});

Given('a run has finished', long, async function (this: FrameworkWorld) {
  await setUpDeployment(this);
});

// The setup's check has two parts: what every `apply` tries from outside, and `confirm-sign-in`, for which the owner
// and then somebody else sign in at a browser and say what they saw.
When("the owner runs the setup's check", long, async function (this: FrameworkWorld) {
  const d: Deployment = this.data.deploy;
  this.data.withFaults = {};
  const tryAll = async (faults: Faults): Promise<void> => {
    for (const [name, fault] of Object.entries(faults)) this.data.withFaults[name] = await fault(d);
  };
  // Once `confirm-sign-in` has passed, the next run takes away what it signs in through, so its faults come first.
  await tryAll(SIGN_IN_FAULTS);
  const signIns = await d.confirmSignIn([d.names.OWNER, d.names.SECOND], GOOD_ANSWERS);
  assert.equal(signIns.code, 0, signIns.err);
  const outside = await d.setUp();
  this.data.report = `${signIns.out}\n${outside.out}`;
  await tryAll(OUTSIDE_FAULTS);
});

const GOOD_ANSWERS = ['refused', 'shown', 'signed out', 'asked', 'none'];
/** Changes one value an Action is told in the tenant, and gives what puts it back. */
function tell(d: Deployment, action: string, name: string, value: string): () => void {
  const { auth0 } = d.w;
  const { id } = auth0.actions.find((a: any) => a.name === `${d.w.name}-${action}`);
  const before = auth0.actionSecrets.get(id);
  auth0.actionSecrets.set(id, { ...before, [name]: value });
  return () => auth0.actionSecrets.set(id, before);
}

/** For a case with a line of its own, the same check where that case has gone wrong. */
type Faults = Record<string, (d: Deployment) => Promise<Run>>;
const OUTSIDE_FAULTS: Faults = {
  'a client a stranger registers': async (d) => {
    d.w.auth0.faults.registersAnyone = true;
    const run = await d.setup();
    d.w.auth0.faults.registersAnyone = false;
    await d.setUp();
    return run;
  },
  'another app in the tenant': async (d) => {
    d.w.auth0.faults.ignoresGrants = true;
    const run = await d.setup();
    d.w.auth0.faults.ignoresGrants = false;
    await d.setUp();
    return run;
  },
  // The Action takes the script for the owner. The run installs it anew, so it goes wrong as it is installed.
  'the script, as SCRIPT alone': async (d) => {
    const { actionSecrets } = d.w.auth0;
    actionSecrets.set = (id: string, values: any) => Map.prototype.set.call(actionSecrets, id, 'SCRIPT_USER_ID' in values ? { ...values, SCRIPT_USER_ID: d.names.IDS.user } : values);
    const run = await d.setup();
    delete actionSecrets.set;
    await d.setUp();
    return run;
  },
};
const SIGN_IN_FAULTS: Faults = {
  'the owner through the chat app': async (d) => {
    const undo = tell(d, 'post-login', 'OWNER_USER_ID', d.names.IDS.script);
    const run = await d.confirmSignIn([d.names.OWNER, d.names.SECOND], GOOD_ANSWERS);
    undo();
    return run;
  },
  // On the admin page the owner says what they see.
  'the owner on the admin page': async (d) => d.confirmSignIn([d.names.OWNER, d.names.SECOND], ['refused', 'not shown', 'signed out', 'asked', 'none']),
  'another Google account on the admin page': async (d) => d.confirmSignIn([d.names.OWNER, d.names.SECOND], ['let in', 'let in', 'shown', 'signed out', 'asked', 'none']),
  // Once the owner is through, the Action takes the second login for the owner.
  'another Google account in the chat app': async (d) => {
    let undo = () => {};
    const run = await d.confirmSignIn([d.names.OWNER, d.names.SECOND], GOOD_ANSWERS, (user) => {
      if (user === d.names.SECOND) undo = tell(d, 'post-login', 'OWNER_AUTH0_USER_ID', d.names.SECOND);
    });
    undo();
    return run;
  },
};

/** Each case above, and a line that reports it as this service has it. The settings' change is no case a check can find. */
const REPORTED: Record<string, RegExp> = {
  'the owner through the chat app': /^Check: the owner's first token: passed$/m,
  'the owner on the admin page': /^Check: the admin page lets the owner in: passed$/m,
  'the script, as SCRIPT alone': /^Check: the script's credential gets a token the service's own check accepts: passed$/m,
  'a stranger who tries to sign up': /^Check: .*\bsign(s|ing)? up\b.*: passed$/im,
  'another Google account in the chat app': /^Check: a second login's token holds no membership: passed$/m,
  'another Google account on the admin page': /^Check: the admin page refuses a second login: passed$/m,
  'a client a stranger registers': /^Check: nobody can register an app: passed$/m,
  "a social account using the owner's email": /^Check: .*\be-?mail\b.*: passed$/im,
  'another app in the tenant': /^Check: an app with no grant gets no token: passed$/m,
  "a password account made with the owner's email": /^Check: .*\bpassword\b.*: passed$/im,
};

/** What a run says of a case that has gone wrong. */
const WHY: Record<string, RegExp> = {
  'the owner through the chat app': /owner's first token isn't as it has to be: the user isn't owner\.user-id/,
  'the owner on the admin page': /didn't say that the admin page shows the owner/,
  'the script, as SCRIPT alone': /script's credential .*: failed \(the user isn't script\.user-id/,
  'another Google account in the chat app': /STRANGER GETS IN: a second login's token holds a claim/,
  'another Google account on the admin page': /STRANGER GETS IN: the admin page lets a second login in/,
  'a client a stranger registers': /register an app: FAILED/,
  'another app in the tenant': /no grant gets no token: FAILED/,
};

Then('it reports each of the cases above as it found them', function (this: FrameworkWorld) {
  const { report, withFaults } = this.data;
  // Once its case has gone wrong, a line there is no longer says passed, and the run fails and says that this is why.
  for (const [name, line] of Object.entries(REPORTED)) {
    if (!line.test(report)) continue;
    assert.ok(name in withFaults, `no fault shows that the line for ${name} means anything`);
    const { code, out, err } = withFaults[name] as Run;
    assert.notEqual(code, 0, name);
    assert.doesNotMatch(out, line, name);
    assert.match(err, WHY[name]!, name);
  }
  const missing = Object.entries(REPORTED).filter(([, line]) => !line.test(report)).map(([name]) => name);
  assert.deepEqual(missing, [], 'the check reports nothing about these');
});
