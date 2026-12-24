import { Given, Then, When } from '@cucumber/cucumber';
import assert from 'node:assert/strict';
import { seedNote } from '../../support/seed.ts';
import { assertRan } from '../../support/outcomes.ts';
import type { FrameworkWorld } from '../../support/world.ts';

const NOTES = '{ notes { id title authorId } }';

async function listNotesAs(world: FrameworkWorld, user: string, roles?: string[]) {
  const token = await world.tokenFor({ user, tenants: { A: roles ?? world.plan.roles } });
  return world.gql({ query: NOTES, token });
}

Given('a notes policy that shows each note only to its writer', function (this: FrameworkWorld) {
  this.plan.superuserSql.push(`
    DROP POLICY anyone_inside ON notes;
    CREATE POLICY writer_only ON notes USING (author_id = current_setting('app.user_id')::uuid);`);
});

Given('users {word} and {word} in household {word} each wrote one note', async function (this: FrameworkWorld, u1: string, u2: string, h: string) {
  for (const user of [u1, u2]) {
    const token = await this.tokenFor({ user, tenants: { [h]: this.plan.roles } });
    const r = await this.gql({ query: `mutation { addNote(title: "${user}'s note") { note { id } errors { __typename } } }`, token });
    assertRan(r);
  }
});

When('{word} lists notes', async function (this: FrameworkWorld, user: string) {
  this.markCalls();
  await listNotesAs(this, user);
});

Then('{word} gets only their own note', function (this: FrameworkWorld, user: string) {
  const r = this.lastResponse();
  assertRan(r);
  const notes = r.json.data.notes as { title: string; authorId: string }[];
  assert.deepEqual(notes.map((n) => n.title), [`${user}'s note`], this.describe(r));
  assert.ok(notes.every((n) => n.authorId === this.user(user)), this.describe(r));
});

Given('a notes policy that shows every note to the EDITOR role', async function (this: FrameworkWorld) {
  this.plan.roles = ['CHAT', 'SCRIPT', 'READER', 'EDITOR'];
  this.plan.superuserSql.push(`
    DROP POLICY anyone_inside ON notes;
    CREATE POLICY writer_only ON notes USING (author_id = current_setting('app.user_id')::uuid);
    CREATE POLICY editors_see_all ON notes USING ('EDITOR' = ANY (string_to_array(current_setting('app.roles'), ',')));`);
  // Notes by other people in the household, and one in another household.
  await this.prepareDatabase();
  this.data.householdNotes = [(await seedNote(this, 'A', 'W1', 'A note by W1')).title, (await seedNote(this, 'A', 'W2', 'A note by W2')).title];
  await seedNote(this, 'B', 'W3', 'B note by W3');
});

When('a caller holding READER and EDITOR lists notes', async function (this: FrameworkWorld) {
  this.markCalls();
  await listNotesAs(this, 'E', ['READER', 'EDITOR']);
});

Then('they get every note in their household', function (this: FrameworkWorld) {
  const r = this.lastResponse();
  assertRan(r);
  assert.deepEqual((r.json.data.notes as { title: string }[]).map((n) => n.title).sort(), [...this.data.householdNotes].sort(), this.describe(r));
});

Given('the service holds a single database connection', function (this: FrameworkWorld) {
  // The host's pool has no setting for its size, but it opens a connection only when none is free, so calls made
  // one after another share one. The steps that rely on it check that they did.
  this.data.singleConnection = true;
});

When('{word} lists notes and then {word} lists notes', async function (this: FrameworkWorld, u1: string, u2: string) {
  this.data.firstObserved = this.plan.observed.length;
  assertRan(await listNotesAs(this, u1));
  assertRan(await listNotesAs(this, u2));
});

Then("{word}'s transaction sees {word} as the user, never {word}", function (this: FrameworkWorld, who: string, same: string, other: string) {
  assert.equal(who, same);
  const seen = this.plan.observed.slice(this.data.firstObserved);
  assert.equal(seen.length, 2, `expected two observations, got ${JSON.stringify(seen)}`);
  if (this.data.singleConnection) assert.equal(seen[1]!.connection, seen[0]!.connection, 'the two calls ran on different connections, so this shows nothing');
  assert.equal(seen[0]!.userId, this.userUuid(other), `the first transaction saw ${seen[0]!.userId}`);
  assert.equal(seen[1]!.userId, this.userUuid(who), `${who}'s transaction saw ${seen[1]!.userId}, not ${this.userUuid(who)}`);
  assert.notEqual(seen[1]!.userId, this.userUuid(other));
});

// Operations that leave something on the connection, and probes that look for it.
function addLeakOperations(world: FrameworkWorld): void {
  const plan = world.plan;
  if (plan.operations.has('copyNotesToTemp')) return;
  plan.types.push(`type Probe {\n  found: Boolean!\n  rows: [String!]!\n}`);
  const allow = () => plan.allow();
  plan.op('copyNotesToTemp', {
    kind: 'query',
    misbehaves: true,
    get sdl() {
      return `: Int! ${allow()}`;
    },
    handler: async ({ tx }) => {
      await tx`create temporary table copied_notes as select title from notes`;
      return (await tx`select count(*)::int as n from copied_notes`)[0]!.n;
    },
  });
  plan.op('findCopiedNotes', {
    kind: 'query',
    get sdl() {
      return `: Probe! ${allow()}`;
    },
    handler: async ({ tx }) => {
      try {
        const rows = await tx.savepoint((sp) => sp`select title from copied_notes`);
        return { found: true, rows: rows.map((r: any) => r.title) };
      } catch {
        return { found: false, rows: [] };
      }
    },
  });
  plan.op('leaveCursor', {
    kind: 'query',
    misbehaves: true,
    get sdl() {
      return `: Int! ${allow()}`;
    },
    handler: async ({ tx }) => {
      await tx`declare leaked_cursor cursor with hold for select title from notes`;
      return 1;
    },
  });
  plan.op('fetchLeakedCursor', {
    kind: 'query',
    get sdl() {
      return `: Probe! ${allow()}`;
    },
    handler: async ({ tx }) => {
      try {
        const rows = await tx.savepoint((sp) => sp`fetch all from leaked_cursor`);
        return { found: true, rows: rows.map((r: any) => r.title) };
      } catch {
        return { found: false, rows: [] };
      }
    },
  });
}

async function asHousehold(world: FrameworkWorld, h: string, query: string) {
  const token = await world.tokenFor({ user: `user-of-${h}`, tenants: { [h]: world.plan.roles } });
  return world.gql({ query, token });
}

When("a handler for household {word} copies {word}'s notes to a temporary table", async function (this: FrameworkWorld, h: string, same: string) {
  assert.equal(h, same);
  addLeakOperations(this);
  await seedNote(this, h, 'W1', `${h} secret note`);
  this.markCalls();
  await asHousehold(this, h, '{ copyNotesToTemp }');
  assert.equal(this.callsOf('copyNotesToTemp'), 1, 'the handler did not run');
});

Then('a handler for household {word} finds no such table', async function (this: FrameworkWorld, h: string) {
  const r = await asHousehold(this, h, '{ findCopiedNotes { found rows } }');
  assertRan(r);
  assert.deepEqual(r.json.data.findCopiedNotes, { found: false, rows: [] }, this.describe(r));
});

When('a handler for household {word} leaves a cursor open past its commit', async function (this: FrameworkWorld, h: string) {
  addLeakOperations(this);
  await seedNote(this, h, 'W1', `${h} secret note`);
  this.markCalls();
  await asHousehold(this, h, '{ leaveCursor }');
  assert.equal(this.callsOf('leaveCursor'), 1, 'the handler did not run');
});

Then("a handler for household {word} can't fetch from that cursor", async function (this: FrameworkWorld, h: string) {
  const r = await asHousehold(this, h, '{ fetchLeakedCursor { found rows } }');
  assertRan(r);
  assert.deepEqual(r.json.data.fetchLeakedCursor, { found: false, rows: [] }, this.describe(r));
});
