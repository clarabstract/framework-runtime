import { Given, Then, When } from '@cucumber/cucumber';
import assert from 'node:assert/strict';
import { newId } from 'service-surfaces-host';
import { ROLES } from '../../support/cluster.ts';
import { seedItems, type Seeded } from '../../support/seed.ts';
import { assertInternal, assertRan, errorsOf } from '../../support/outcomes.ts';
import type { FrameworkWorld } from '../../support/world.ts';
import type { Surface } from '../../support/surfaces.ts';
import { assertRanOutcome, resultList, showOutcome } from '../../support/surface-outcomes.ts';

const items = (world: FrameworkWorld, h: string): Seeded[] => world.data.items?.[h] ?? [];

async function asHousehold(world: FrameworkWorld, h: string, query: string, variables?: Record<string, unknown>) {
  const token = await world.tokenFor({ user: `user-of-${h}`, tenants: { [h]: world.plan.roles } });
  return world.gql({ query, token, ...(variables ? { variables } : {}) });
}

Given('households {word} and {word} each have two items', async function (this: FrameworkWorld, a: string, b: string) {
  await seedItems(this, a, [`${a} item 1`, `${a} item 2`]);
  await seedItems(this, b, [`${b} item 1`, `${b} item 2`]);
});

Given("no handler's SQL mentions a tenant", function (this: FrameworkWorld) {
  // The service's ordinary handlers. Handlers a scenario adds to misbehave on purpose are marked and left out.
  const ordinary = [...this.plan.operations].filter(([, d]) => !d.misbehaves && d.handler.toString());
  const mention = ordinary.filter(([name, d]) => name !== 'whoami' && /tenant/i.test(d.handler.toString()));
  assert.deepEqual(mention.map(([n]) => n), [], 'these handlers mention a tenant');
  assert.ok(!/tenant/i.test(this.plan.operations.get('items')!.handler.toString()));
});

// 'a caller in household {word} lists items over {surface}' is in steps/shared/lists-items.steps.ts (REST uses it too).

Then("they get {word}'s two items and none of {word}'s", function (this: FrameworkWorld, a: string, b: string) {
  if (this.outcome) {
    const o = this.outcome;
    assertRanOutcome(o);
    const got = resultList(o, 'items').map((i: { id: string }) => i.id).sort();
    assert.deepEqual(got, items(this, a).map((i) => i.wire).sort(), showOutcome(o));
    for (const other of items(this, b)) assert.ok(!o.text.includes(other.wire) && !o.text.includes(other.title), `${b}'s item is in the answer`);
    return;
  }
  const r = this.lastResponse();
  assertRan(r);
  const got = (r.json.data.items as { id: string; title: string }[]).map((i) => i.id).sort();
  assert.deepEqual(got, items(this, a).map((i) => i.wire).sort(), this.describe(r));
  for (const other of items(this, b)) assert.ok(!r.text.includes(other.wire) && !r.text.includes(other.title), `${b}'s item is in the answer`);
});

When("a caller in household {word} removes one of {word}'s items by its ID", async function (this: FrameworkWorld, a: string, b: string) {
  const target = items(this, b)[0]!;
  this.markCalls();
  await asHousehold(this, a, 'mutation($id: ID!) { removeItem(id: $id) { id errors { __typename ... on Error { message } } } }', { id: target.wire });
});

Then('{word} still has both items', async function (this: FrameworkWorld, h: string) {
  const rows = await this.rows(`select id from items where tenant_id = '${this.householdUuid(h)}' order by id`);
  assert.deepEqual(rows.map((r) => r.id).sort(), items(this, h).map((i) => i.uuid).sort());
});

When("a handler for household {word} inserts a row carrying {word}'s tenant", async function (this: FrameworkWorld, a: string, b: string) {
  // `tenant` is a reserved argument name, so B's tenant comes in as `owner`.
  this.plan.op('insertItemFor', {
    kind: 'mutation',
    misbehaves: true,
    sdl: '(owner: String!): AddItemPayload! @effect(kind: WRITE) @allow(roles: [CHAT, SCRIPT])',
    handler: async ({ tx, args }) => {
      const [row] = await tx`insert into items (tenant_id, id, title) values (${args.owner}, ${newId()}, 'planted') returning id, title`;
      return { item: row, errors: [] };
    },
  });
  this.data.counts = { [a]: await this.countIn('items', a), [b]: await this.countIn('items', b) };
  this.markCalls();
  await asHousehold(this, a, 'mutation($owner: String!) { insertItemFor(owner: $owner) { item { id } } }', { owner: this.householdUuid(b) });
  assert.equal(this.callsOf('insertItemFor'), 1, 'the handler did not run');
});

Then('the insert fails', function (this: FrameworkWorld) {
  const r = this.lastResponse();
  assert.ok(errorsOf(r).length > 0 && r.json?.data == null, `expected the call to fail: ${this.describe(r)}`);
  assertInternal(r);
});

Then('nothing is written in either household', async function (this: FrameworkWorld) {
  for (const [h, n] of Object.entries(this.data.counts as Record<string, number>)) assert.equal(await this.countIn('items', h), n, `household ${h} changed`);
  const [planted] = await this.rows(`select count(*)::int as n from items where title = 'planted'`);
  assert.equal(planted.n, 0);
});

When("SQL runs on the service's login with no tenant set", async function (this: FrameworkWorld) {
  const db = await this.prepareDatabase();
  const sql = db.connect(ROLES.service, { max: 1 });
  try {
    this.data.noTenant = { rows: [...(await sql`select id, title from items`)] };
  } catch (error) {
    this.data.noTenant = { error };
  }
});

Then('the statement fails', function (this: FrameworkWorld) {
  assert.ok(this.data.noTenant.error, `the statement ran and returned ${this.data.noTenant.rows?.length} rows`);
  this.log(`Failed with: ${(this.data.noTenant.error as Error).message}`);
});

Then('no row from either household comes back', function (this: FrameworkWorld) {
  assert.equal(this.data.noTenant.rows, undefined);
});

When('a handler for household {word} sets the tenant to {word} and adds an item', async function (this: FrameworkWorld, a: string, b: string) {
  const target = this.householdUuid(b);
  this.plan.op('switchTenantAndAdd', {
    kind: 'mutation',
    misbehaves: true,
    sdl: ': AddItemPayload! @effect(kind: WRITE) @allow(roles: [CHAT, SCRIPT])',
    handler: async ({ tx }) => {
      await tx`select set_config('app.tenant_id', ${target}, true)`;
      const [row] = await tx`insert into items (id, title) values (${newId()}, 'switched') returning id, title`;
      return { item: row, errors: [] };
    },
  });
  this.data.counts = { [a]: await this.countIn('items', a), [b]: await this.countIn('items', b) };
  this.markCalls();
  await asHousehold(this, a, 'mutation { switchTenantAndAdd { item { id } } }');
  assert.equal(this.callsOf('switchTenantAndAdd'), 1, 'the handler did not run');
});

Then('neither household has a new item', async function (this: FrameworkWorld) {
  for (const [h, n] of Object.entries(this.data.counts as Record<string, number>)) assert.equal(await this.countIn('items', h), n, `household ${h} changed`);
});
