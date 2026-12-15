import { Given, Then, When } from '@cucumber/cucumber';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type postgres from 'postgres';
import { describeError, type GuardWorld } from '../support/world.ts';

const TITLE = 'the note a handler wrote';

// The same handler for both: only how the operation is declared differs.
const insertNote = async (tx: postgres.TransactionSql) => [...(await tx`insert into notes (id, title) values (${randomUUID()}, ${TITLE}) returning id`)];

Given(/^a (query|mutation) whose handler inserts a note$/, function (this: GuardWorld, kind: string) {
  this.data.kind = kind;
});

When(/^a caller runs the (query|mutation)$/, async function (this: GuardWorld, kind: string) {
  assert.equal(kind, this.data.kind);
  await this.call({ household: 'A', readOnly: kind === 'query' }, async (tx) => {
    this.data.handlerRan = true;
    return insertNote(tx);
  });
  assert.ok(this.data.handlerRan, 'the handler did not run');
});

Then('no note was added', async function (this: GuardWorld) {
  assert.equal(await this.countIn('notes'), 0);
});

Then('the note exists afterwards', async function (this: GuardWorld) {
  assert.equal(this.callError, undefined, `the call failed: ${describeError(this.callError)}`);
  const rows = await this.rows(`select tenant_id, title from notes`);
  assert.deepEqual(rows, [{ tenant_id: this.household('A'), title: TITLE }]);
});
