import { Given, Then, When } from '@cucumber/cucumber';
import assert from 'node:assert/strict';
import { newId } from 'service-surfaces-host';
import { declaredError } from '../../support/handler-results.ts';
import { assertRan } from '../../support/outcomes.ts';
import type { FrameworkWorld } from '../../support/world.ts';

const NOTE = 'the written note';
const TAG = 'the written tag';

// transactions.all-or-nothing: one mutation that writes a note and then a tag,
// whose behaviour after the note each scenario picks.
Given('an operation that writes a note and then a tag', function (this: FrameworkWorld) {
  const world = this;
  world.data.noteThenTag = 'succeed';
  this.plan.op('addNoteAndTag', {
    kind: 'mutation',
    misbehaves: true,
    sdl: '(title: String!, label: String!): AddNotePayload! @effect(kind: WRITE) @allow(roles: [CHAT, SCRIPT])',
    handler: async ({ tx, args }) => {
      const [note] = await tx`insert into notes (id, title) values (${newId()}, ${args.title}) returning id, title, author_id`;
      // A label of 'fail' breaks the tags table's check constraint.
      const label = world.data.noteThenTag === 'tag fails' ? 'fail' : args.label;
      await tx`insert into tags (id, label) values (${newId()}, ${label})`;
      const result = { note: { id: note!.id, title: note!.title, authorId: note!.author_id } };
      if (world.data.noteThenTag === 'declared error') return { ...result, errors: [declaredError('NotFound', { message: 'Refused after writing both.' })] };
      return { ...result, errors: [] };
    },
  });
});

async function runNoteThenTag(world: FrameworkWorld) {
  world.markCalls();
  await world.gqlAs(`mutation { addNoteAndTag(title: "${NOTE}", label: "${TAG}") { note { id } errors { __typename } } }`);
  assert.equal(world.callsOf('addNoteAndTag'), 1, 'the handler did not run');
}

When('it succeeds', async function (this: FrameworkWorld) {
  await runNoteThenTag(this);
  assertRan(this.lastResponse());
});

Then('the next operation sees the note and the tag', async function (this: FrameworkWorld) {
  const r = await this.gqlAs('{ notesAndTags { notes tags } }');
  assertRan(r);
  assert.deepEqual(r.json.data.notesAndTags, { notes: [NOTE], tags: [TAG] }, this.describe(r));
});

When('it returns a declared error after writing both', async function (this: FrameworkWorld) {
  this.data.noteThenTag = 'declared error';
  await runNoteThenTag(this);
  const r = this.lastResponse();
  assert.equal(r.json?.data?.addNoteAndTag?.errors?.[0]?.__typename, 'NotFound', this.describe(r));
});

async function count(world: FrameworkWorld, table: 'notes' | 'tags', column: string, value: string): Promise<number> {
  const [row] = await world.rows(`select count(*)::int as n from ${table} where ${column} = '${value}'`);
  return row.n;
}

Then('neither the note nor the tag exists', async function (this: FrameworkWorld) {
  assert.equal(await count(this, 'notes', 'title', NOTE), 0, 'the note exists');
  assert.equal(await count(this, 'tags', 'label', TAG), 0, 'the tag exists');
});

When('the tag write fails after the note was written', async function (this: FrameworkWorld) {
  this.data.noteThenTag = 'tag fails';
  await runNoteThenTag(this);
  assert.ok(this.lastResponse().json?.errors?.length, `expected the call to fail: ${this.describe()}`);
});

Then('the note does not exist either', async function (this: FrameworkWorld) {
  assert.equal(await count(this, 'notes', 'title', NOTE), 0, 'the note exists');
});

// transactions.reads-cannot-write
const WRITE_QUERY = 'the note a query wrote';

Given('a query whose handler inserts a note', function (this: FrameworkWorld) {
  this.data.target = 'writeFromQuery';
  this.plan.op('writeFromQuery', {
    kind: 'query',
    misbehaves: true,
    sdl: ': Note @allow(roles: [CHAT, SCRIPT])',
    handler: async ({ tx }) => {
      const [row] = await tx`insert into notes (id, title) values (${newId()}, ${WRITE_QUERY}) returning id, title, author_id`;
      return { id: row!.id, title: row!.title, authorId: row!.author_id };
    },
  });
  this.data.document = '{ writeFromQuery { id } }';
});

Given('a mutation whose handler inserts a note', function (this: FrameworkWorld) {
  this.data.target = 'addNote';
  this.data.document = `mutation { addNote(title: "${WRITE_QUERY}") { note { id } errors { __typename } } }`;
});

When(/^a caller runs the (query|mutation)$/, async function (this: FrameworkWorld, _kind: string) {
  this.markCalls();
  await this.gqlAs(this.data.document);
  assert.equal(this.callsOf(this.data.target), 1, 'the handler did not run');
});

Then('the note exists afterwards', async function (this: FrameworkWorld) {
  assertRan(this.lastResponse());
  assert.equal(await count(this, 'notes', 'title', WRITE_QUERY), 1);
});
