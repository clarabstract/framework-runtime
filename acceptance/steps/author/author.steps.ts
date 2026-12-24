import { Given, Then } from '@cucumber/cucumber';
import assert from 'node:assert/strict';
import { newId } from 'service-surfaces-host';
import { declaredError } from '../../support/handler-results.ts';
import { request } from '../../support/http.ts';
import { assertRan } from '../../support/outcomes.ts';
import type { FrameworkWorld } from '../../support/world.ts';
import { SURFACE_LABELS, type Surface } from '../../support/surfaces.ts';
import { assertRanOutcome, resultList, showOutcome } from '../../support/surface-outcomes.ts';

// author.reserved-argument-names
Given('a mutation addNote with an argument named {word}', function (this: FrameworkWorld, name: string) {
  const op = this.plan.operations.get('addNote')!;
  this.plan.op('addNote', { ...op, sdl: `(title: String!, ${name}: String): AddNotePayload! @effect(kind: WRITE) @allow(roles: [CHAT, SCRIPT])` });
  this.data.names = { it: name };
});

Given('a service that turns {word} off', function (this: FrameworkWorld, surface: string) {
  this.plan.surfaces = { [surface.toLowerCase()]: false };
});

Given('a query {word} with an argument named {word}', function (this: FrameworkWorld, query: string, name: string) {
  this.plan.op(query, { kind: 'query', sdl: `(${name}: String): [Note!]! @allow(roles: [CHAT, SCRIPT])`, handler: () => [] });
});

// author.schema-and-handlers
const THREE = ['items', 'addItem', 'removeItem'];

Given('a schema with one query and two mutations', function (this: FrameworkWorld) {
  for (const name of [...this.plan.operations.keys()]) if (!THREE.includes(name)) this.plan.operations.delete(name);
  const kinds = [...this.plan.operations.values()].map((d) => d.kind).sort();
  assert.deepEqual(kinds, ['mutation', 'mutation', 'query']);
});

Given('a handler for each of the three', function (this: FrameworkWorld) {
  assert.deepEqual(Object.keys(this.plan.handlers()).sort(), [...THREE].sort());
});

/** Calls every operation of the three-operation service over GraphQL. */
async function callAllOverGraphql(world: FrameworkWorld): Promise<void> {
  assertRan(await world.gqlAs('mutation { addItem(title: "called") { item { id } errors { __typename } } }'));
  const id = world.lastResponse().json.data.addItem.item.id;
  assertRan(await world.gqlAs('{ items { id title } }'));
  assert.deepEqual(world.lastResponse().json.data.items, [{ id, title: 'called' }]);
  assertRan(await world.gqlAs(`mutation { removeItem(id: "${id}") { id errors { __typename } } }`));
  for (const name of THREE) assert.ok(world.callsOf(name) >= 1, `${name} did not run`);
}

/** Adds an item, lists it and removes it over a surface other than GraphQL, as that surface's client would. */
async function callAllOver(world: FrameworkWorld, surface: Surface): Promise<void> {
  const before = Object.fromEntries(THREE.map((n) => [n, world.callsOf(n)]));
  const title = `called over ${surface}`;
  const added = await world.callOver(surface, 'addItem', { title });
  assertRanOutcome(added);
  const id = (added.data as any)?.item?.id;
  assert.ok(typeof id === 'string', `no item ID came back over ${surface}: ${showOutcome(added)}`);
  const listed = await world.callOver(surface, 'items', {});
  assertRanOutcome(listed);
  assert.ok(resultList(listed, 'items').some((i: any) => i.id === id && i.title === title), `the list over ${surface} lacks the item: ${showOutcome(listed)}`);
  const removed = await world.callOver(surface, 'removeItem', { id });
  assertRanOutcome(removed);
  assert.equal((removed.data as any)?.id, id, `removeItem over ${surface}: ${showOutcome(removed)}`);
  for (const name of THREE) assert.equal(world.callsOf(name), (before[name] ?? 0) + 1, `${name}'s handler didn't run once over ${surface}`);
}

Then('each of the three can be called on all five surfaces', async function (this: FrameworkWorld) {
  await callAllOverGraphql(this);
  for (const surface of SURFACE_LABELS) if (surface !== 'GraphQL') await callAllOver(this, surface);
});

Then('its operations can be called on the other four surfaces', async function (this: FrameworkWorld) {
  const off = Object.entries(this.plan.surfaces ?? {}).filter(([, on]) => on === false).map(([name]) => name);
  assert.deepEqual(off, ['mcp']);
  await callAllOverGraphql(this);
  for (const surface of ['REST', 'JSON-RPC', 'Connect'] as const) await callAllOver(this, surface);
});

Then('a request to MCP is answered as not found', async function (this: FrameworkWorld) {
  const service = await this.service();
  const r = await request(`${service.url}/mcp`, {
    method: 'POST',
    headers: { authorization: `Bearer ${await this.tokenFor()}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
  });
  assert.equal(r.status, 404, this.describe(r));
});

const OPERATIONS: Record<string, { kind: 'query' | 'mutation'; sdl: string }> = {
  list: { kind: 'query', sdl: ': [Item!]! @allow(roles: [CHAT, SCRIPT])' },
  add: { kind: 'mutation', sdl: '(title: String!): AddItemPayload! @effect(kind: WRITE) @allow(roles: [CHAT, SCRIPT])' },
};

const names = (words: string) => words.split(/,\s*/);

Given('a schema with the operations {}', function (this: FrameworkWorld, words: string) {
  this.plan.operations.clear();
  for (const name of names(words)) {
    const def = OPERATIONS[name];
    assert.ok(def, `no operation called ${name} in the test service`);
    this.plan.op(name, {
      ...def,
      handler: async ({ tx, args }) => {
        if (name === 'list') return tx`select id, title from items`;
        const [row] = await tx`insert into items (id, title) values (${newId()}, ${args.title}) returning id, title`;
        return row ? { item: row, errors: [] } : { item: null, errors: [declaredError('TitleTaken', { message: 'taken', item: null })] };
      },
    });
  }
});

Given('handlers for {}', function (this: FrameworkWorld, words: string) {
  this.plan.handlerNames = names(words);
});
