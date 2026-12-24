// memberships.fixed-household: auth0-membership-stub's two Action handlers run with fake Auth0 `event`
// and `api` objects; the claims they set are signed by the suite's local issuer, as Auth0 would sign
// them, and the token is presented to a running service.
import { Given, Then, When } from '@cucumber/cucumber';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { decodeJwt } from 'jose';
import type { FrameworkWorld } from '../../support/world.ts';
import { SURFACES } from '../../support/world.ts';
import { assertRefusedAs, showOutcome } from '../../support/surface-outcomes.ts';

const stub = createRequire(import.meta.url)('auth0-membership-stub/membership-stub.cjs') as {
  onExecutePostLogin(event: unknown, api: unknown): Promise<void>;
  onExecuteCredentialsExchange(event: unknown, api: unknown): Promise<void>;
};

// Fake values only.
const OWNER_AUTH0_USER_ID = 'auth0|000000000000000000000000';
const OWNER_EMAIL = 'owner@example.test';
const SCRIPT_CLIENT_ID = 'script-client-id-for-tests';
const OTHER_AUDIENCE = 'https://other-service.example.test/mcp';

async function secrets(world: FrameworkWorld): Promise<Record<string, string>> {
  const issuer = await world.issuer();
  return {
    CLAIM_NAMESPACE: issuer.namespace,
    SERVICE_AUDIENCE: world.plan.audience,
    HOUSEHOLD_ID: world.household('H'),
    OWNER_AUTH0_USER_ID,
    OWNER_USER_ID: world.user('owner'),
    SCRIPT_CLIENT_ID,
    SCRIPT_USER_ID: world.user('script'),
    ADMIN_UI_CLIENT_ID: ADMIN_APP,
    SERVICE_ROLES: world.plan.roles.join(' '),
  };
}

/** Runs one handler and signs what Auth0 would issue: its standard claims plus the custom claims the Action set. */
async function issue(world: FrameworkWorld, trigger: 'login' | 'credentials', who: { sub: string; user?: Record<string, unknown>; clientId: string; audience?: string }): Promise<void> {
  const issuer = await world.issuer();
  const ns = issuer.namespace;
  const audience = who.audience ?? world.plan.audience;
  const set: Record<string, unknown> = {};
  const denials: unknown[][] = [];
  const api = {
    accessToken: { setCustomClaim: (name: string, value: unknown) => void (set[name] = value) },
    access: { deny: (...reason: unknown[]) => void denials.push(reason) },
  };
  const event = {
    secrets: await secrets(world),
    resource_server: { identifier: audience },
    client: { client_id: who.clientId, name: 'a client' },
    ...(who.user ? { user: who.user } : {}),
    ...(trigger === 'credentials' ? { request: { hostname: 'tenant.example.test' }, transaction: { requested_scopes: [] } } : { transaction: { protocol: 'oidc-basic-profile' } }),
  };
  if (trigger === 'login') await stub.onExecutePostLogin(event, api);
  else await stub.onExecuteCredentialsExchange(event, api);
  world.log(`The Action set: ${JSON.stringify(set)}`);
  world.data.claimsSet = set;
  world.data.denied = denials.length > 0;
  world.data.whoami = undefined;
  world.token = undefined;
  // Auth0 gives no token once an Action has denied the login.
  if (world.data.denied) {
    world.log(`The Action denied it: ${JSON.stringify(denials)}`);
    return;
  }
  // issueToken always writes its own user, tenants and default claims; they are taken out, so the
  // token carries exactly what the Action set.
  const token = await issuer.issueToken({
    audience,
    userId: 'unused',
    tenants: {},
    scopes: [`${world.plan.serviceName}:read`, `${world.plan.serviceName}:write`],
    claims: { [`${ns}user_id`]: undefined, [`${ns}tenants`]: undefined, [`${ns}default_tenant`]: undefined, sub: who.sub, ...set },
  });
  world.token = token;
  world.data.payload = decodeJwt(token);
  world.log(`Token payload: ${JSON.stringify(world.data.payload)}`);
}

const CHAT_APP = 'chat-client-id';
const ADMIN_APP = 'admin-page-client-id';
const APPS: Record<string, string> = { 'the chat app': CHAT_APP, 'the admin page': ADMIN_APP };

/** One of a user's identities, as Auth0 lists them. */
const identity = (id: string) => ({ provider: id.split('|')[0], user_id: id.split('|')[1], connection: 'a-connection', isSocial: !id.startsWith('auth0|') });

const person = (id: string, email: string, linked: unknown[] = []) => ({ user_id: id, email, email_verified: true, identities: [identity(id), ...linked] });

async function ownerLogsIn(world: FrameworkWorld, clientId: string, audience?: string): Promise<void> {
  await issue(world, 'login', {
    sub: OWNER_AUTH0_USER_ID,
    user: person(OWNER_AUTH0_USER_ID, OWNER_EMAIL, world.data.linked ? [world.data.linked] : []),
    clientId,
    ...(audience ? { audience } : {}),
  });
}

Given(/^a service that declares the roles (\w+(?:, \w+)*) and (\w+)$/, function (this: FrameworkWorld, first: string, last: string) {
  this.plan.roles = [...first.split(', '), last];
});

When(/^the owner logs in for the service through (the chat app|the admin page)$/, async function (this: FrameworkWorld, app: string) {
  await ownerLogsIn(this, APPS[app]!);
});

When("the owner signs in on the service's admin page", async function (this: FrameworkWorld) {
  await ownerLogsIn(this, ADMIN_APP);
});

Given("the owner is signed in on the service's admin page", async function (this: FrameworkWorld) {
  await ownerLogsIn(this, ADMIN_APP);
  assert.deepEqual(await claim(this, 'tenants'), { [this.household('H')]: this.plan.roles });
});

When('the owner calls a CHAT-only operation with their token', async function (this: FrameworkWorld) {
  this.plan.op('chatOnly', { kind: 'query', sdl: ': Whoami! @allow(roles: [CHAT])', handler: this.plan.operations.get('whoami')!.handler });
  await ownerLogsIn(this, CHAT_APP);
  this.data.whoami = (await this.callOver('GraphQL', 'chatOnly', {}, { token: this.token! })).data;
});

Then("it runs in the household as the owner's internal user ID", function (this: FrameworkWorld) {
  const o = this.lastOutcome();
  assert.ok(!o.failed, `the call was refused: ${showOutcome(o)}`);
  assert.equal(this.data.whoami.tenantId, this.householdUuid('H'));
  assert.equal(this.data.whoami.userId, this.userUuid('owner'));
  assert.equal(this.data.whoami.handlerUserId, this.user('owner'));
});

// Another identity linked to the owner's user.
Given(/^(another account|another account of the owner's|an account the owner doesn't have) is linked to the owner's Auth0 user$/, function (this: FrameworkWorld, which: string) {
  const email = which === "an account the owner doesn't have" ? 'someone@example.test' : OWNER_EMAIL;
  this.data.linked = { ...identity('google-oauth2|000000000000000000002'), profileData: { email, email_verified: true } };
});

function assertLoginRefused(world: FrameworkWorld): void {
  assert.ok(world.data.denied, 'the login was not refused');
  assert.equal(world.token, undefined, 'a token was given');
  assert.deepEqual(world.data.claimsSet, {}, 'claims were set on a refused login');
}

Then('the login is refused, and no token is given', function (this: FrameworkWorld) {
  assertLoginRefused(this);
});

Given("the owner's login was refused because of a linked identity", async function (this: FrameworkWorld) {
  this.data.linked = identity('google-oauth2|000000000000000000002');
  await ownerLogsIn(this, CHAT_APP);
  assertLoginRefused(this);
});

When('that identity is unlinked', function (this: FrameworkWorld) {
  this.data.linked = undefined;
});

When('the owner logs in again through the chat app', async function (this: FrameworkWorld) {
  await ownerLogsIn(this, CHAT_APP);
});

When('the script gets a token with its client credential', async function (this: FrameworkWorld) {
  await issue(this, 'credentials', { sub: `${SCRIPT_CLIENT_ID}@clients`, clientId: SCRIPT_CLIENT_ID });
});

const STRANGER = 'auth0|111111111111111111111111';

When(/^(someone else logging in with their own account|someone signing up another way with the owner's email|another client credential allowed the service|someone else signing in on the service's admin page) gets a token for the service$/, async function (this: FrameworkWorld, who: string) {
  switch (who) {
    case 'someone else logging in with their own account':
      return issue(this, 'login', { sub: STRANGER, user: person(STRANGER, 'someone@example.test'), clientId: CHAT_APP });
    case "someone else signing in on the service's admin page":
      return issue(this, 'login', { sub: STRANGER, user: person(STRANGER, 'someone@example.test'), clientId: ADMIN_APP });
    case "someone signing up another way with the owner's email": {
      // Another connection (a social login) with the owner's address, verified by that provider.
      const id = 'google-oauth2|000000000000000000001';
      return issue(this, 'login', { sub: id, user: person(id, OWNER_EMAIL), clientId: CHAT_APP });
    }
    default:
      return issue(this, 'credentials', { sub: 'other-client-id@clients', clientId: 'other-client-id' });
  }
});

When("the owner gets a token for a service the stub isn't installed for", async function (this: FrameworkWorld) {
  await ownerLogsIn(this, CHAT_APP, OTHER_AUDIENCE);
});

async function claim(world: FrameworkWorld, name: 'user_id' | 'tenants' | 'default_tenant'): Promise<unknown> {
  return (world.data.payload as Record<string, unknown>)[await world.claim(name)];
}

/** Who the running service takes the token's caller to be: whoami over GraphQL, with no Tenant-Id header. */
async function whoami(world: FrameworkWorld): Promise<Record<string, any>> {
  if (world.data.whoami) return world.data.whoami;
  const o = await world.callOver('GraphQL', 'whoami', {}, { token: world.token! });
  assert.ok(!o.failed, `the service refused the token: ${showOutcome(o)}`);
  world.data.whoami = o.data;
  world.log(`The service sees: ${JSON.stringify(o.data)}`);
  return o.data as Record<string, any>;
}

Then(/^the token lists the household with the (CHAT|SCRIPT) role only$/, async function (this: FrameworkWorld, role: string) {
  assert.deepEqual(await claim(this, 'tenants'), { [this.household('H')]: [role] });
  const who = await whoami(this);
  assert.equal(who.tenantId, this.householdUuid('H'));
  assert.deepEqual(who.handlerRoles, [role]);
});

Then('the token lists the household with all three roles', async function (this: FrameworkWorld) {
  assert.equal(this.plan.roles.length, 3);
  assert.deepEqual(await claim(this, 'tenants'), { [this.household('H')]: this.plan.roles });
  assert.deepEqual([...(await whoami(this)).handlerRoles].sort(), [...this.plan.roles].sort());
});

Then('it marks the household as the default', async function (this: FrameworkWorld) {
  assert.equal(await claim(this, 'default_tenant'), this.household('H'));
  // The call named no tenant, so it ran in the token's default.
  assert.equal((await whoami(this)).tenantId, this.householdUuid('H'));
});

Then(/^it carries the (owner|script)'s internal user ID$/, async function (this: FrameworkWorld, who: string) {
  const id = this.user(who);
  assert.equal(await claim(this, 'user_id'), id);
  const seen = await whoami(this);
  assert.equal(seen.handlerUserId, id, 'the service took another user ID');
  assert.equal(seen.userId, this.userUuid(who));
  assert.notEqual(seen.handlerUserId, (this.data.payload as any).sub);
});

Then(/^(?:the login isn't refused, and )?the token lists no household$/, async function (this: FrameworkWorld) {
  assert.ok(!this.data.denied && this.token, 'the login was refused');
  assert.equal(await claim(this, 'tenants'), undefined, `the token lists ${JSON.stringify(await claim(this, 'tenants'))}`);
  assert.equal(await claim(this, 'default_tenant'), undefined, 'the token marks a default tenant');
});

Then('it carries no internal user ID', async function (this: FrameworkWorld) {
  assert.equal(await claim(this, 'user_id'), undefined);
});

Then('every call with it is refused as unauthenticated', async function (this: FrameworkWorld) {
  for (const surface of SURFACES) {
    this.markCalls();
    const o = await this.callOver(surface, 'items', {}, { token: this.token! });
    assertRefusedAs(o, 'unauthenticated');
    assert.equal(this.plan.calls.length - this.data.callMark, 0, `items ran over ${surface}`);
  }
});
