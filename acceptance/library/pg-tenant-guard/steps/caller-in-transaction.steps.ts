import { Given, Then, When } from '@cucumber/cucumber';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type postgres from 'postgres';
import type { GuardWorld } from '../support/world.ts';

type Tx = postgres.TransactionSql;

const listNotes = async (tx: Tx) => [...(await tx`select title, author_id from notes order by title`)].map((r) => ({ title: r.title as string, author_id: r.author_id as string }));
const addNote = (title: string) => async (tx: Tx) => void (await tx`insert into notes (id, title) values (${randomUUID()}, ${title})`);

async function seedNote(world: GuardWorld, household: string, author: string, title: string): Promise<void> {
  const db = await world.db();
  await db.su`insert into notes (tenant_id, id, title, author_id) values (${world.household(household)}, ${randomUUID()}, ${title}, ${world.user(author)})`;
}

const WRITER_ONLY = `DROP POLICY notes_policy_1 ON notes;
  CREATE POLICY writer_only ON notes USING (author_id = current_setting('app.user_id')::uuid);`;

Given('a notes policy that shows each note only to its writer', function (this: GuardWorld) {
  this.after.push({ as: 'owner', text: WRITER_ONLY });
});

Given('users {word} and {word} in household {word} each wrote one note', async function (this: GuardWorld, u1: string, u2: string, h: string) {
  for (const user of [u1, u2]) await this.ran({ household: h, user }, addNote(`${user}'s note`));
  assert.equal(await this.countIn('notes', h), 2);
});

When('{word} lists notes', async function (this: GuardWorld, user: string) {
  await this.call({ household: 'A', user, readOnly: true }, listNotes);
});

Then('{word} gets only their own note', function (this: GuardWorld, user: string) {
  assert.equal(this.callError, undefined, String(this.callError));
  assert.deepEqual(this.callResult, [{ title: `${user}'s note`, author_id: this.user(user) }]);
});

Given('a notes policy that shows every note to the EDITOR role', async function (this: GuardWorld) {
  this.after.push({
    as: 'owner',
    text: `${WRITER_ONLY}
  CREATE POLICY editors_see_all ON notes USING ('EDITOR' = ANY (string_to_array(current_setting('app.roles'), ',')));`,
  });
  // Notes by other people in the household, and one in another household.
  await seedNote(this, 'A', 'W1', 'A note by W1');
  await seedNote(this, 'A', 'W2', 'A note by W2');
  await seedNote(this, 'B', 'W3', 'B note by W3');
});

When('a caller holding READER and EDITOR lists notes', async function (this: GuardWorld) {
  // Without the role, the same caller sees none of them: the policy is what lets them through.
  assert.deepEqual(await this.ran({ household: 'A', user: 'E', roles: ['READER'], readOnly: true }, listNotes), []);
  await this.call({ household: 'A', user: 'E', roles: ['READER', 'EDITOR'], readOnly: true }, listNotes);
});

Then('they get every note in their household', function (this: GuardWorld) {
  assert.equal(this.callError, undefined, String(this.callError));
  assert.deepEqual((this.callResult as { title: string }[]).map((n) => n.title), ['A note by W1', 'A note by W2']);
});

Given('the service holds a single database connection', function (this: GuardWorld) {
  this.max = 1;
});

interface Seen {
  pid: number;
  tenant: string;
  user: string;
  roles: string;
}

const observe = async (tx: Tx): Promise<Seen> => {
  await listNotes(tx);
  const [row] = await tx`select pg_backend_pid() as pid, current_setting('app.tenant_id') as tenant, current_setting('app.user_id') as "user", current_setting('app.roles') as roles`;
  return { pid: row!.pid, tenant: row!.tenant, user: row!.user, roles: row!.roles };
};

When('{word} lists notes and then {word} lists notes', async function (this: GuardWorld, u1: string, u2: string) {
  this.data.seen = [
    await this.ran({ household: 'A', user: u1, roles: ['CHAT', 'ADMIN'], readOnly: true }, observe),
    await this.ran({ household: 'B', user: u2, roles: [], readOnly: true }, observe),
  ];
});

Then("{word}'s transaction sees {word} as the user, never {word}", async function (this: GuardWorld, who: string, same: string, other: string) {
  assert.equal(who, same);
  const [first, second] = this.data.seen as [Seen, Seen];
  assert.equal(first.pid, second.pid, 'the two calls ran on different connections');
  assert.deepEqual({ ...first, pid: 0 }, { pid: 0, tenant: this.household('A'), user: this.user(other), roles: 'CHAT,ADMIN' });
  assert.deepEqual({ ...second, pid: 0 }, { pid: 0, tenant: this.household('B'), user: this.user(who), roles: '' });
  // And nothing of either is left on the connection once both are done.
  const sql = await this.sql();
  const [left] = await sql`select pg_backend_pid() as pid, current_setting('app.tenant_id', true) as tenant, current_setting('app.user_id', true) as "user", current_setting('app.roles', true) as roles`;
  assert.equal(left!.pid, first.pid);
  for (const key of ['tenant', 'user', 'roles']) assert.ok(left![key] == null || left![key] === '', `${key} is still ${left![key]} on the connection`);
});

interface Probe {
  pid: number;
  found: boolean;
  rows: string[];
}

/** Looks for what an earlier call left, without failing its own transaction when it isn't there. */
const probe = (text: string) => async (tx: Tx): Promise<Probe> => {
  const [me] = await tx`select pg_backend_pid() as pid`;
  try {
    const rows = await tx.savepoint((sp) => sp.unsafe(text));
    return { pid: me!.pid, found: true, rows: rows.map((r) => r.title as string) };
  } catch {
    return { pid: me!.pid, found: false, rows: [] };
  }
};

/** A handler for household `h` that runs `leave` on its transaction, with a note of the household's there to carry off. */
async function leaveBehind(world: GuardWorld, h: string, leave: string): Promise<void> {
  await seedNote(world, h, 'W1', `${h} secret note`);
  await world.call({ household: h }, async (tx) => {
    const [me] = await tx`select pg_backend_pid() as pid`;
    world.data.pid = me!.pid;
    await tx.unsafe(leave);
    return 1;
  });
  assert.ok(world.data.pid, 'the handler did not run');
}

async function assertNothingFound(world: GuardWorld, h: string, look: string): Promise<void> {
  const found = await world.ran({ household: h }, probe(look));
  assert.equal(found.pid, world.data.pid, 'the second handler ran on another connection');
  assert.deepEqual({ found: found.found, rows: found.rows }, { found: false, rows: [] });
}

When("a handler for household {word} copies {word}'s notes to a temporary table", async function (this: GuardWorld, h: string, same: string) {
  assert.equal(h, same);
  await leaveBehind(this, h, 'create temporary table copied_notes as select title from notes');
});

Then('a handler for household {word} finds no such table', async function (this: GuardWorld, h: string) {
  await assertNothingFound(this, h, 'select title from copied_notes');
});

When('a handler for household {word} leaves a cursor open past its commit', async function (this: GuardWorld, h: string) {
  await leaveBehind(this, h, 'declare leaked_cursor cursor with hold for select title from notes');
});

Then("a handler for household {word} can't fetch from that cursor", async function (this: GuardWorld, h: string) {
  await assertNothingFound(this, h, 'fetch all from leaked_cursor');
});
