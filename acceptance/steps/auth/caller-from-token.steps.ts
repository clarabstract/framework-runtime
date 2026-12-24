import { Given, Then, When } from '@cucumber/cucumber';
import assert from 'node:assert/strict';
import type { Seeded } from '../../support/seed.ts';
import { assertRan, codesOf } from '../../support/outcomes.ts';
import type { FrameworkWorld } from '../../support/world.ts';
import type { Surface } from '../../support/surfaces.ts';
import { showOutcome } from '../../support/surface-outcomes.ts';

const WHOAMI = '{ whoami { tenantId userId roles handlerUserId handlerRoles } }';

async function callWhoami(world: FrameworkWorld, headers: Record<string, string> = {}) {
  world.data.target = 'whoami';
  world.markCalls();
  return world.gql({ query: WHOAMI, token: world.token!, headers });
}

Given(/^a token listing household (\w) with role (\w+)$/, async function (this: FrameworkWorld, h: string, role: string) {
  this.token = await this.tokenFor({ tenants: { [h]: [role] } });
});

// 'a token listing households H and G, with H as the default' and '... and marking no default' are in steps/shared/tokens.steps.ts (mcp uses them too).

Given(/^a token listing household (\w) only$/, async function (this: FrameworkWorld, h: string) {
  this.token = await this.tokenFor({ tenants: { [h]: this.plan.roles } });
});

Given(/^a token listing (\w) with (\w+) and (\w) with (\w+), (\w) the default$/, async function (this: FrameworkWorld, h: string, hr: string, g: string, gr: string, d: string) {
  this.token = await this.tokenFor({ tenants: { [h]: [hr], [g]: [gr] }, defaultTenant: d });
});

Given(/^a token listing household (\w) with roles (\S+) and (\S+)$/, async function (this: FrameworkWorld, h: string, r1: string, r2: string) {
  this.token = await this.tokenFor({ tenants: { [h]: [r1, r2] } });
});

Given(/^a token listing household (\w) with its roles given as one word$/, async function (this: FrameworkWorld, h: string) {
  this.token = await this.tokenFor({ tenants: { [h]: 'CHAT' } });
});

When('the request names no tenant', async function (this: FrameworkWorld) {
  await callWhoami(this);
});

When(/^the request's Tenant-Id header names household (\w)$/, async function (this: FrameworkWorld, h: string) {
  await callWhoami(this, { 'Tenant-Id': this.household(h) });
});

Then(/^the operation runs in (\w)(?: as an? (\w+) caller)?$/, function (this: FrameworkWorld, h: string, role?: string) {
  const r = this.lastResponse();
  assertRan(r);
  const who = r.json.data.whoami;
  assert.equal(who.tenantId, this.householdUuid(h), `ran in another tenant: ${this.describe(r)}`);
  if (role) {
    assert.equal(who.roles, role, this.describe(r));
    assert.deepEqual(who.handlerRoles, [role], this.describe(r));
  }
});

When(/^a request naming (\w) in its header calls a (\w+)-only operation$/, async function (this: FrameworkWorld, g: string, role: string) {
  const name = `${role.toLowerCase()}Only`;
  this.plan.op(name, { kind: 'query', sdl: `: Whoami! @allow(roles: [${role}])`, handler: this.plan.operations.get('whoami')!.handler });
  this.data.target = name;
  this.markCalls();
  await this.gql({ query: `{ ${name} { tenantId } }`, token: this.token!, headers: { 'Tenant-Id': this.household(g) } });
});

// 'households {word} and {word} each have one item' is in steps/shared/lists-items.steps.ts (mcp uses it too).

When(/^the caller lists items over (GraphQL|MCP|REST|JSON-RPC|Connect), naming (\w) in the header$/, async function (this: FrameworkWorld, surface: string, h: string) {
  this.markCalls();
  if (surface !== 'GraphQL') {
    await this.callOver(surface as Surface, 'items', {}, { token: this.token!, headers: { 'Tenant-Id': this.household(h) } });
    return undefined;
  }
  await this.gql({ query: '{ items { id title } }', token: this.token!, headers: { 'Tenant-Id': this.household(h) } });
  return undefined;
});

When('the caller calls the list tool with tenant {word} and no header', async function (this: FrameworkWorld, h: string) {
  this.markCalls();
  await this.callOver('MCP', 'items', { tenant: this.household(h) }, { token: this.token! });
});

When(/^the caller lists items over (GraphQL|MCP|REST|JSON-RPC|Connect), passing argument tenant (\w)$/, async function (this: FrameworkWorld, surface: string, k: string) {
  this.markCalls();
  if (surface !== 'GraphQL') {
    // As an argument of the call. Connect's contract has no such field, so a typed client can't send one:
    // the Connect protocol's JSON request is written by hand instead.
    await this.callOver(surface as Surface, 'items', { tenant: this.household(k) }, { token: this.token!, ...(surface === 'Connect' ? { connect: 'raw-json' as const } : {}) });
    return undefined;
  }
  // The only place a GraphQL caller can pass an argument: in the document, on the field.
  await this.gql({ query: `{ items(tenant: "${this.household(k)}") { id title } }`, token: this.token! });
  return undefined;
});

const itemOf = (world: FrameworkWorld, h: string): Seeded => (world.data.items as Record<string, Seeded[]>)[h]![0]!;

Then("{word}'s item is not in the answer", function (this: FrameworkWorld, k: string) {
  const item = itemOf(this, k);
  if (this.outcome) {
    this.log(`Answer: ${showOutcome(this.outcome)}`);
    assert.ok(!this.outcome.closed, `no answer: ${showOutcome(this.outcome)}`);
    assert.ok(!this.outcome.text.includes(item.wire) && !this.outcome.text.includes(item.title), `${k}'s item is in the answer: ${showOutcome(this.outcome)}`);
    return;
  }
  const r = this.lastResponse();
  this.log(`Answer: ${this.describe(r)}`);
  assert.ok(!r.text.includes(item.wire) && !r.text.includes(item.title), `${k}'s item is in the answer: ${this.describe(r)}`);
});

Given('a token that carries a user ID', function (this: FrameworkWorld) {
  this.data.withUser = true;
});

Given('lists {}, marking {word} as default', async function (this: FrameworkWorld, tenants: string, d: string) {
  assert.ok(this.data.withUser);
  const listed: Record<string, string[]> = {};
  if (tenants !== 'no household') {
    for (const h of tenants.replace(/ only$/, '').split(' and ')) listed[h] = this.plan.roles;
  }
  const ns = (await this.issuer()).namespace;
  this.token = await this.tokenFor({
    tenants: listed,
    ...(d === 'none' ? {} : { defaultTenant: d }),
    // An empty map lists no household; make sure no claim stands in for one.
    ...(tenants === 'no household' ? { claims: { [`${ns}tenants`]: {} } } : {}),
  });
});

Given('a schema declaring the roles {word} and {word}', function (this: FrameworkWorld, a: string, b: string) {
  this.plan.roles = [a, b];
});

When('the request runs in {word}', async function (this: FrameworkWorld, h: string) {
  await callWhoami(this);
  assertRan(this.lastResponse());
  assert.equal(this.lastResponse().json.data.whoami.tenantId, this.householdUuid(h));
});

Then("the caller's roles are {word} only", function (this: FrameworkWorld, role: string) {
  const who = this.lastResponse().json.data.whoami;
  assert.deepEqual(who.handlerRoles, [role], `the handler saw ${JSON.stringify(who.handlerRoles)}`);
  assert.equal(who.roles, role, `the transaction saw ${JSON.stringify(who.roles)}`);
});

When('the caller calls an operation that allows {word}', async function (this: FrameworkWorld, role: string) {
  const name = `${role.toLowerCase()}Only`;
  this.plan.op(name, { kind: 'query', sdl: `: Whoami! @allow(roles: [${role}])`, handler: this.plan.operations.get('whoami')!.handler });
  this.data.target = name;
  this.markCalls();
  await this.gql({ query: `{ ${name} { tenantId } }`, token: this.token! });
});

Then('the token is not refused as unauthenticated', function (this: FrameworkWorld) {
  const r = this.lastResponse();
  assert.notEqual(r.status, 401, this.describe(r));
  assert.ok(!codesOf(r).includes('UNAUTHENTICATED'), this.describe(r));
});

Given('a token whose subject is {}', function (this: FrameworkWorld, subject: string) {
  this.data.subject = subject;
});

Given('whose user claim is {word}', async function (this: FrameworkWorld, userId: string) {
  this.token = await this.tokenFor({ user: userId, claims: { sub: this.data.subject } });
});

When('the request runs', async function (this: FrameworkWorld) {
  await callWhoami(this);
});

Then('the handler sees user {word}', function (this: FrameworkWorld, userId: string) {
  const r = this.lastResponse();
  assertRan(r);
  assert.equal(r.json.data.whoami.handlerUserId, userId, this.describe(r));
  assert.equal(r.json.data.whoami.userId, this.userUuid(userId), this.describe(r));
});

Given('an otherwise valid token with no user claim', async function (this: FrameworkWorld) {
  const ns = (await this.issuer()).namespace;
  this.token = await this.tokenFor({ claims: { [`${ns}user_id`]: undefined } });
});

Given('a signed token with no user claim that lists no household', async function (this: FrameworkWorld) {
  const ns = (await this.issuer()).namespace;
  this.token = await this.tokenFor({ tenants: {}, claims: { [`${ns}user_id`]: undefined, [`${ns}tenants`]: undefined } });
});

// One household listed twice: the same ID written in small and in capital letters, as two keys of the claim.
Given(/^a token listing household (\w) twice, in different letter case$/, function (this: FrameworkWorld, h: string) {
  const id = this.household(h);
  assert.notEqual(id, id.toUpperCase(), 'this ID has no letters to write in capitals');
  this.data.listed = { [id]: this.plan.roles, [id.toUpperCase()]: this.plan.roles };
});

Given(/^listing (?:household (\w) once|no other household) and marking (no|\w)(?: as the)? default$/, async function (this: FrameworkWorld, g: string | undefined, d: string) {
  const { namespace } = await this.issuer();
  this.token = await this.tokenFor({
    ...(d === 'no' ? {} : { defaultTenant: d }),
    claims: { [`${namespace}tenants`]: { ...this.data.listed, ...(g ? { [this.household(g)]: this.plan.roles } : {}) } },
  });
});
