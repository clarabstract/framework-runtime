import { Given, Then, When } from '@cucumber/cucumber';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type postgres from 'postgres';
import { describeError, type GuardWorld } from '../support/world.ts';

type Tx = postgres.TransactionSql;
interface Item {
  id: string;
  title: string;
}

// The ordinary handlers: what a service author writes, with the tenant forgotten.
const HANDLERS = {
  listItems: async (tx: Tx) => [...(await tx`select id, title from items order by title`)].map((r) => ({ id: r.id as string, title: r.title as string })),
  removeItem: (id: string) => async (tx: Tx) => [...(await tx`delete from items where id = ${id} returning id`)].map((r) => r.id as string),
};

const items = (world: GuardWorld, h: string): Item[] => world.data.items[h];

Given('households {word} and {word} each have two items', async function (this: GuardWorld, a: string, b: string) {
  const db = await this.db();
  this.data.items = {};
  for (const h of [a, b]) {
    this.data.items[h] = [];
    for (const title of [`${h} item 1`, `${h} item 2`]) {
      const id = randomUUID();
      await db.su`insert into items (tenant_id, id, title) values (${this.household(h)}, ${id}, ${title})`;
      this.data.items[h].push({ id, title });
    }
  }
});

Given("no handler's SQL mentions a tenant", function () {
  for (const [name, handler] of Object.entries(HANDLERS)) assert.ok(!/tenant/i.test(handler.toString()), `${name} mentions a tenant`);
});

When('a caller in household {word} lists items over {}', function (this: GuardWorld, _h: string, surface: string) {
  this.log(`Skipped: needs the ${surface} surface of a running service, which is not built to its new contract yet.`);
  return 'skipped';
});

Then("they get {word}'s two items and none of {word}'s", function () {
  return 'skipped';
});

When("a caller in household {word} removes one of {word}'s items by its ID", async function (this: GuardWorld, a: string, b: string) {
  // The same handler does remove a row of the caller's own household, so finding nothing below is the wall's doing.
  const db = await this.db();
  const own = randomUUID();
  await db.su`insert into items (tenant_id, id, title) values (${this.household(a)}, ${own}, 'one to remove')`;
  assert.deepEqual(await this.ran({ household: a }, HANDLERS.removeItem(own)), [own]);
  await this.call({ household: a }, HANDLERS.removeItem(items(this, b)[0]!.id));
});

Then('the result is not found', function (this: GuardWorld) {
  assert.equal(this.callError, undefined, `the call failed: ${describeError(this.callError)}`);
  assert.deepEqual(this.callResult, [], 'the handler found a row to remove');
});

Then('{word} still has both items', async function (this: GuardWorld, h: string) {
  const rows = await this.rows(`select id from items where tenant_id = '${this.household(h)}'`);
  assert.deepEqual(rows.map((r) => r.id).sort(), items(this, h).map((i) => i.id).sort());
});

async function keepCounts(world: GuardWorld, ...households: string[]): Promise<void> {
  world.data.counts = {};
  for (const h of households) world.data.counts[h] = await world.countIn('items', h);
  world.data.total = await world.countIn('items');
}

async function assertUnchanged(world: GuardWorld): Promise<void> {
  for (const [h, n] of Object.entries(world.data.counts as Record<string, number>)) assert.equal(await world.countIn('items', h), n, `household ${h} changed`);
  assert.equal(await world.countIn('items'), world.data.total, 'a row was written for some other tenant');
}

When("a handler for household {word} inserts a row carrying {word}'s tenant", async function (this: GuardWorld, a: string, b: string) {
  await keepCounts(this, a, b);
  const owner = this.household(b);
  await this.call({ household: a }, async (tx) => {
    this.data.handlerRan = true;
    return [...(await tx`insert into items (tenant_id, id, title) values (${owner}, ${randomUUID()}, 'planted') returning id`)];
  });
  assert.ok(this.data.handlerRan, 'the handler did not run');
});

Then('the insert fails', function (this: GuardWorld) {
  assert.ok(this.callError instanceof Error, `expected the insert to fail; the call resolved with ${JSON.stringify(this.callResult)}`);
  this.log(`Rejected with ${describeError(this.callError)}`);
});

Then('nothing is written in either household', async function (this: GuardWorld) {
  await assertUnchanged(this);
});

async function attempt(run: () => Promise<Iterable<unknown>>): Promise<{ rows?: unknown[]; error?: unknown }> {
  try {
    return { rows: [...(await run())] };
  } catch (error) {
    return { error };
  }
}

When("SQL runs on the service's login with no tenant set", async function (this: GuardWorld) {
  this.max = 1;
  const sql = await this.serving();
  const fresh = await attempt(() => sql`select id, title from items`);
  // And again once the same connection has served a tenant.
  await this.ran({ household: 'A' }, HANDLERS.listItems);
  const used = await attempt(() => sql`select id, title from items`);
  this.data.noTenant = { 'on a fresh connection': fresh, 'after serving household A': used };
});

Then('the statement fails', function (this: GuardWorld) {
  for (const [when, got] of Object.entries(this.data.noTenant as Record<string, { rows?: unknown[]; error?: unknown }>)) {
    assert.ok(got.error, `${when}, the statement ran and returned ${got.rows?.length} rows`);
    this.log(`${when}, it failed with ${describeError(got.error)}`);
  }
});

Then('no row from either household comes back', function (this: GuardWorld) {
  for (const got of Object.values(this.data.noTenant as Record<string, { rows?: unknown[] }>)) assert.equal(got.rows, undefined);
});

When('a handler for household {word} sets the tenant to {word} and adds an item', async function (this: GuardWorld, a: string, b: string) {
  await keepCounts(this, a, b);
  const target = this.household(b);
  await this.call({ household: a }, async (tx) => {
    this.data.handlerRan = true;
    await tx`select set_config('app.tenant_id', ${target}, true)`;
    return [...(await tx`insert into items (id, title) values (${randomUUID()}, 'switched') returning id`)];
  });
  assert.ok(this.data.handlerRan, 'the handler did not run');
});

Then('neither household has a new item', async function (this: GuardWorld) {
  await assertUnchanged(this);
});
