// jsonrpc.method-per-operation and jsonrpc.batches: requests written by hand, as the JSON-RPC 2.0
// specification has them, POSTed to /jsonrpc.
import { Given, Then, When } from '@cucumber/cucumber';
import assert from 'node:assert/strict';
import { declaredError } from '../../support/handler-results.ts';
import { DEFAULT_MAX_BATCH_SIZE } from 'jsonrpc-surface';
import type { FrameworkWorld } from '../../support/world.ts';
import { request, type HttpResponse } from '../../support/http.ts';
import { outcomeFromHttp } from '../../support/surfaces.ts';
import { seedItems } from '../../support/seed.ts';

/** POSTs `body` (text as is, anything else as JSON) to /jsonrpc as the default caller. */
async function rpc(world: FrameworkWorld, body: unknown): Promise<HttpResponse> {
  const service = await world.service();
  await world.baseline();
  const token = world.token ?? (await world.tokenFor());
  world.markCalls();
  world.data.itemsBefore = await world.countIn('items');
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  const r = await request(`${service.url}/jsonrpc`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'application/json' },
    body: text,
  });
  world.data.rpc = r;
  world.recordOutcome(outcomeFromHttp('JSON-RPC', r));
  world.log(`POST /jsonrpc ${text.slice(0, 300)} -> ${r.status} ${r.text.slice(0, 600)}`);
  return r;
}

const call = (id: number | undefined, method: string, params?: unknown) => ({
  jsonrpc: '2.0',
  ...(id !== undefined ? { id } : {}),
  method,
  ...(params !== undefined ? { params } : {}),
});

async function titles(world: FrameworkWorld): Promise<string[]> {
  return (await world.rows(`select title from items where tenant_id = '${world.householdUuid('A')}' order by title`)).map((r) => r.title);
}

// ---------- method-per-operation

When(/^a caller with a valid token sends (a call to an operation, params by name|a call to a method that doesn't exist|a call with params given by position|a body that isn't valid JSON|an object with no jsonrpc member)$/, async function (this: FrameworkWorld, what: string) {
  const [seeded] = await seedItems(this, 'A', ['Dune']);
  this.data.seeded = seeded;
  switch (what) {
    case 'a call to an operation, params by name':
      this.data.expected = { id: 41, result: { id: seeded!.wire, title: 'Dune' } };
      await rpc(this, call(41, 'item', { id: seeded!.wire }));
      return;
    case "a call to a method that doesn't exist":
      await rpc(this, call(42, 'noSuchMethod', {}));
      return;
    case 'a call with params given by position':
      await rpc(this, call(43, 'item', [seeded!.wire]));
      return;
    case "a body that isn't valid JSON":
      await rpc(this, '{"jsonrpc":"2.0","id":44,"method":"items",');
      return;
    case 'an object with no jsonrpc member':
      await rpc(this, { id: 45, method: 'items', params: {} });
      return;
  }
});

When('a caller sends a call to an adding operation with no id', async function (this: FrameworkWorld) {
  this.data.titlesBefore = await titles(this);
  await rpc(this, call(undefined, 'addItem', { title: 'Dune' }));
});

Then('the item is added', async function (this: FrameworkWorld) {
  assert.deepEqual(await titles(this), [...this.data.titlesBefore, 'Dune'].sort());
});

Then('no reply comes back', function (this: FrameworkWorld) {
  const r = this.data.rpc as HttpResponse;
  // JSON-RPC 2.0 section 4.1: the server must not reply to a notification. Over HTTP the answer has no body.
  assert.equal(r.text, '', `expected no reply; got HTTP ${r.status} ${r.text.slice(0, 300)}`);
  assert.ok(r.status === 204 || r.status === 200 || r.status === 202, `expected a success status with no body; got ${r.status}`);
  this.log(`HTTP ${r.status}, empty body`);
});

// ---------- batches

Given('a batch cap of {int} calls', function (this: FrameworkWorld, cap: number) {
  // The host gives the JSON-RPC surface no cap of its own, so the surface's default is the service's cap.
  assert.equal(DEFAULT_MAX_BATCH_SIZE, cap, `the JSON-RPC surface's batch cap is ${DEFAULT_MAX_BATCH_SIZE}`);
  this.data.cap = cap;
});

function replies(world: FrameworkWorld): any[] {
  const r = world.data.rpc as HttpResponse;
  assert.equal(r.status, 200, `HTTP ${r.status} ${r.text.slice(0, 400)}`);
  assert.ok(Array.isArray(r.json), `expected one array of replies: ${r.text.slice(0, 400)}`);
  return r.json;
}

When('a caller sends a batch adding Dune, Dune again, then Alien', async function (this: FrameworkWorld) {
  await rpc(this, [call(1, 'addItem', { title: 'Dune' }), call(2, 'addItem', { title: 'Dune' }), call(3, 'addItem', { title: 'Alien' })]);
});

Then('Dune and Alien are on the list', async function (this: FrameworkWorld) {
  const all = replies(this);
  assert.equal(all.length, 3, JSON.stringify(all));
  assert.deepEqual(await titles(this), ['Alien', 'Dune']);
});

Then('the reply for the second call is the declared duplicate error', function (this: FrameworkWorld) {
  const second = replies(this).find((r) => r.id === 2);
  assert.ok(second, 'no reply with id 2');
  assert.ok(second.error, `expected an error: ${JSON.stringify(second)}`);
  assert.equal(second.error.code, -32009, `expected the declared-error code: ${JSON.stringify(second)}`);
  assert.equal(second.error.data?.errors?.[0]?.__typename, 'TitleTaken', JSON.stringify(second));
  for (const id of [1, 3]) {
    const other = replies(this).find((r) => r.id === id);
    assert.ok(other && 'result' in other && !other.error, `call ${id} should have its result: ${JSON.stringify(other)}`);
  }
});

When('a caller sends a batch adding Dune and then removing Dune', async function (this: FrameworkWorld) {
  // Removing by title, so the second call needs nothing from the first's reply.
  this.plan.op('removeItemTitled', {
    kind: 'mutation',
    sdl: `(title: String!): RemovePayload! @effect(kind: DESTRUCTIVE) ${this.plan.allow()}`,
    handler: async ({ tx, args }) => {
      const [row] = await tx<{ id: string }[]>`delete from items where title = ${args.title} returning id`;
      if (!row) return { id: null, errors: [declaredError('NotFound', { message: 'No item has that title.' })] };
      return { id: row.id, errors: [] };
    },
  });
  await rpc(this, [call(1, 'addItem', { title: 'Dune' }), call(2, 'removeItemTitled', { title: 'Dune' })]);
});

Then("Dune isn't on the list", async function (this: FrameworkWorld) {
  const all = replies(this);
  for (const r of all) assert.ok('result' in r && !r.error, `expected each call to run: ${JSON.stringify(all)}`);
  assert.ok(!(await titles(this)).includes('Dune'), 'Dune is on the list');
  const order = this.plan.calls.slice(this.data.callMark ?? 0).map((c) => c.operation);
  assert.deepEqual(order, ['addItem', 'removeItemTitled']);
});

When('a caller sends a batch of {int} calls that each add an item', async function (this: FrameworkWorld, n: number) {
  this.data.titlesBefore = await titles(this);
  await rpc(this, Array.from({ length: n }, (_, i) => call(i + 1, 'addItem', { title: `Item ${i + 1}` })));
});

Then('the whole batch is refused', function (this: FrameworkWorld) {
  const r = this.data.rpc as HttpResponse;
  assert.ok(r.json && !Array.isArray(r.json) && r.json.error, `expected one error for the whole batch: HTTP ${r.status} ${r.text.slice(0, 400)}`);
  assert.equal(this.plan.calls.length - (this.data.callMark ?? 0), 0, 'a call in the batch ran');
  this.log(`Refused with ${JSON.stringify(r.json)}`);
});

// 'no item is added' is in steps/shared/lists-items.steps.ts (connect uses it too).

When('a caller sends an empty batch', async function (this: FrameworkWorld) {
  await rpc(this, []);
});
