import { Given, Then, When } from '@cucumber/cucumber';
import assert from 'node:assert/strict';
import { newId } from 'service-surfaces-host';
import { decodeId } from '../../support/ids.ts';
import { assertRan, assertTopLevel } from '../../support/outcomes.ts';
import type { FrameworkWorld } from '../../support/world.ts';
import type { Surface } from '../../support/surfaces.ts';
import { assertRanOutcome, showOutcome } from '../../support/surface-outcomes.ts';

Given('an item with ID {word}', async function (this: FrameworkWorld, wire: string) {
  const uuid = decodeId(wire);
  assert.ok(uuid, `${wire} is not an ID`);
  const db = await this.prepareDatabase();
  await db.su`insert into items (tenant_id, id, title) values (${this.householdUuid('A')}, ${uuid}, 'the item')`;
  this.data.itemId = wire;
});

When('a caller looks up the item by {word}', async function (this: FrameworkWorld, id: string) {
  this.markCalls();
  await this.gqlAs('query($id: ID!) { item(id: $id) { id title } }', { variables: { id } });
});

Then('the result is the item', function (this: FrameworkWorld) {
  const r = this.lastResponse();
  assertRan(r);
  assert.deepEqual(r.json.data.item, { id: this.data.itemId, title: 'the item' }, this.describe(r));
});

Then('the result is bad input', function (this: FrameworkWorld) {
  assertTopLevel(this.lastResponse(), 'BAD_USER_INPUT');
});

When(/^a caller gets the item over (GraphQL|MCP|REST|JSON-RPC|Connect)$/, async function (this: FrameworkWorld, surface: string) {
  this.markCalls();
  if (surface !== 'GraphQL') {
    await this.callOver(surface as Surface, 'item', { id: this.data.itemId });
    return undefined;
  }
  // The ID goes in as the item's UUID's wire form and comes back as the service writes it.
  await this.gqlAs('query($id: ID!) { item(id: $id) { id title } }', { variables: { id: this.data.itemId } });
  return undefined;
});

Then('its ID reads {word}', function (this: FrameworkWorld, wire: string) {
  if (this.outcome) {
    assertRanOutcome(this.outcome);
    assert.equal((this.outcome.data as any).id, wire, showOutcome(this.outcome));
    return;
  }
  const r = this.lastResponse();
  assertRan(r);
  assert.equal(r.json.data.item.id, wire, this.describe(r));
});

When('two items are created one after the other', async function (this: FrameworkWorld) {
  const ids: string[] = [];
  for (const title of ['first', 'second']) {
    assertRan(await this.gqlAs(`mutation { addItem(title: "${title}") { item { id } errors { __typename } } }`));
    ids.push(this.lastResponse().json.data.addItem.item.id);
  }
  this.data.created = ids;
});

Then("the second one's ID sorts after the first one's", function (this: FrameworkWorld) {
  const [first, second] = this.data.created as string[];
  assert.ok(second! > first!, `${second} sorts before ${first}`);
});

const FIELD: Record<string, string> = { date: 'day', 'date-time': 'at', decimal: 'amount' };

When(/^a caller sends (\S+) as a (date|date-time|decimal)$/, async function (this: FrameworkWorld, value: string, type: string) {
  if (!this.plan.operations.has('addEvent')) {
    this.plan.op('addEvent', {
      kind: 'mutation',
      sdl: '(day: Date, at: DateTime, amount: Decimal): AddEventPayload! @effect(kind: WRITE) @allow(roles: [CHAT, SCRIPT])',
      handler: async ({ tx, args }) => {
        const [row] = await tx`insert into events (id, day, at, amount)
          values (${newId()}, ${args.day ?? null}, ${args.at ?? null}, ${args.amount ?? null}) returning id, day, at, amount`;
        return { event: row, errors: [] };
      },
    });
  }
  this.data.sent = { type, value, field: FIELD[type] };
  this.markCalls();
  const field = FIELD[type]!;
  const gqlType = type === 'date' ? 'Date' : type === 'date-time' ? 'DateTime' : 'Decimal';
  await this.gqlAs(`mutation($v: ${gqlType}) { addEvent(${field}: $v) { event { id ${field} } errors { __typename } } }`, { variables: { v: value } });
});

Then('it is stored as that date', async function (this: FrameworkWorld) {
  assertRan(this.lastResponse());
  const rows = await this.rows(`select to_char(day, 'YYYY-MM-DD') as day from events`);
  assert.deepEqual(rows.map((r) => r.day), [this.data.sent.value]);
  assert.equal(this.lastResponse().json.data.addEvent.event.day, this.data.sent.value, this.describe());
});

Then('it is refused as bad input', async function (this: FrameworkWorld) {
  assertTopLevel(this.lastResponse(), 'BAD_USER_INPUT');
  assert.equal(await this.countIn('events'), 0, 'the value was stored');
});

Then('it reads {}', function (this: FrameworkWorld, expected: string) {
  const r = this.lastResponse();
  assertRan(r);
  assert.equal(r.json.data.addEvent.event[this.data.sent.field], expected, this.describe(r));
});
