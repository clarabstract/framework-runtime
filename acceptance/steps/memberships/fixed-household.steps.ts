// memberships.fixed-household: auth0-membership-stub's two Action handlers run with fake Auth0 `event`
// and `api` objects; the claims they set are signed by the suite's local issuer, as Auth0 would sign
// them, and the token is presented to a running service.
import { Then, When } from '@cucumber/cucumber';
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
  };
}

/** Runs one handler and signs what Auth0 would issue: its standard claims plus the custom claims the Action set. */
async function issue(world: FrameworkWorld, trigger: 'login' | 'credentials', who: { sub: string; user?: Record<string, unknown>; clientId: string; audience?: string }): Promise<void> {
  const issuer = await world.issuer();
  const ns = issuer.namespace;
  const audience = who.audience ?? world.plan.audience;
  const set: Record<string, unknown> = {};
  const api = { accessToken: { setCustomClaim: (name: string, value: unknown) => void (set[name] = value) } };
  const event = {
    secrets: await secrets(world),
    resource_server: { identifier: audience },
    client: { client_id: who.clientId, name: 'a client' },
    ...(who.user ? { user: who.user } : {}),
    ...(trigger === 'credentials' ? { request: { hostname: 'tenant.example.test' }, transaction: { requested_scopes: [] } } : {}),
  };
  if (trigger === 'login') await stub.onExecutePostLogin(event, api);
  else await stub.onExecuteCredentialsExchange(event, api);
  world.log(`The Action set: ${JSON.stringify(set)}`);
  world.data.claimsSet = set;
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

When('the owner logs in for the first service', async function (this: FrameworkWorld) {
  await issue(this, 'login', { sub: OWNER_AUTH0_USER_ID, user: { user_id: OWNER_AUTH0_USER_ID, email: OWNER_EMAIL, email_verified: true }, clientId: 'chat-client-id' });
});

When('the script gets a token with its client credential', async function (this: FrameworkWorld) {
  await issue(this, 'credentials', { sub: `${SCRIPT_CLIENT_ID}@clients`, clientId: SCRIPT_CLIENT_ID });
});

When(/^(someone else logging in with their own account|someone signing up another way with the owner's email|another client credential allowed the first service) gets a token for the first service$/, async function (this: FrameworkWorld, who: string) {
  switch (who) {
    case 'someone else logging in with their own account':
      await issue(this, 'login', { sub: 'auth0|111111111111111111111111', user: { user_id: 'auth0|111111111111111111111111', email: 'someone@example.test', email_verified: true }, clientId: 'chat-client-id' });
      return;
    case "someone signing up another way with the owner's email":
      // Another connection (a social login) with the owner's address, verified by that provider.
      await issue(this, 'login', { sub: 'google-oauth2|000000000000000000000001', user: { user_id: 'google-oauth2|000000000000000000000001', email: OWNER_EMAIL, email_verified: true }, clientId: 'chat-client-id' });
      return;
    case 'another client credential allowed the first service':
      await issue(this, 'credentials', { sub: 'other-client-id@clients', clientId: 'other-client-id' });
      return;
  }
});

When("the owner gets a token for another service's audience", async function (this: FrameworkWorld) {
  await issue(this, 'login', { sub: OWNER_AUTH0_USER_ID, user: { user_id: OWNER_AUTH0_USER_ID, email: OWNER_EMAIL, email_verified: true }, clientId: 'chat-client-id', audience: OTHER_AUDIENCE });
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

Then('the token lists no household', async function (this: FrameworkWorld) {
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
