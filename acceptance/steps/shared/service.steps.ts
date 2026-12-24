// Steps more than one area uses: starting the service and the outcome of a call.
import { Then, When, defineParameterType } from '@cucumber/cucumber';
import assert from 'node:assert/strict';
import type { FrameworkWorld } from '../../support/world.ts';
import { SURFACES } from '../../support/world.ts';
import { assertNamed, refusalText } from '../../support/naming.ts';
import { assertNotAllowed } from '../../support/outcomes.ts';
import { assertAnswer, assertNotFoundOutcome, assertRanOutcome, assertRefusedAs, showOutcome } from '../../support/surface-outcomes.ts';
import {
  assertInternal,
  assertNotFound,
  assertRan,
  assertRefused,
  assertTopLevel,
  assertUnauthenticated,
  codesOf,
  errorsOf,
} from '../../support/outcomes.ts';

defineParameterType({
  name: 'surface',
  regexp: new RegExp(SURFACES.map((s) => s.replace('-', '\\-')).join('|')),
  transformer: (s: string) => s,
});

When('the service starts', async function (this: FrameworkWorld) {
  await this.start();
});

/** Whatever the scenario last started: the service, or the local issuer on its own. */
function lastStartError(world: FrameworkWorld): { started: boolean; error: unknown } {
  if (world.data.issuerStart) return world.data.issuerStart;
  assert.ok(world.started, 'nothing was started');
  return { started: world.startError === undefined, error: world.startError };
}

Then('it starts', function (this: FrameworkWorld) {
  const { started, error } = lastStartError(this);
  assert.ok(started, `expected it to start; it refused: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`);
});

Then('it refuses to start', function (this: FrameworkWorld) {
  const { started, error } = lastStartError(this);
  assert.ok(!started, 'expected it to refuse to start; it started');
  this.log(`Refused with: ${refusalText(error)}`);
});

Then(/^it refuses to start, naming (.+)$/, function (this: FrameworkWorld, phrase: string) {
  const { started, error } = lastStartError(this);
  assert.ok(!started, 'expected it to refuse to start; it started');
  this.log(`Refused with: ${refusalText(error)}`);
  assertNamed(this, error, phrase);
});

// Each reads the last call made with callOver when there is one (any surface), else the last GraphQL answer.
Then('the call runs', function (this: FrameworkWorld) {
  if (this.outcome) assertRanOutcome(this.outcome);
  else assertRan(this.lastResponse());
  if (this.data.target) assert.ok(this.callsOf(this.data.target) > 0, `expected ${this.data.target}'s handler to run`);
});

Then('the call is refused as bad input', function (this: FrameworkWorld) {
  if (this.outcome) return assertRefusedAs(this.outcome, 'bad input');
  assertTopLevel(this.lastResponse(), 'BAD_USER_INPUT');
});

Then('the call is refused as not allowed', function (this: FrameworkWorld) {
  if (this.outcome) return assertRefusedAs(this.outcome, 'not allowed');
  assertNotAllowed(this.lastResponse());
});

Then('the call is refused as unauthenticated', function (this: FrameworkWorld) {
  if (this.outcome) return assertRefusedAs(this.outcome, 'unauthenticated');
  assertUnauthenticated(this.lastResponse());
});

Then('the call fails as an internal error', function (this: FrameworkWorld) {
  if (this.outcome) return assertRefusedAs(this.outcome, 'internal');
  assertInternal(this.lastResponse());
});

Then('the call is refused', function (this: FrameworkWorld) {
  if (this.outcome) assert.ok(this.outcome.failed, `expected a refusal: ${showOutcome(this.outcome)}`);
  else assertRefused(this.lastResponse());
  if (this.data.target) assert.equal(this.callsOf(this.data.target), 0, `expected ${this.data.target}'s handler not to run`);
});

Then('the operation never runs', function (this: FrameworkWorld) {
  const mark = this.data.callMark ?? 0;
  const ran = this.plan.calls.slice(mark);
  assert.equal(ran.length, 0, `expected no handler to run; ran: ${ran.map((c) => c.operation).join(', ')}`);
});

// auth.refused-before-body, graphql.links-are-ids. A step that sent writes sets `sentWrites`, so that one running would show as a note.
Then('no operation runs', async function (this: FrameworkWorld) {
  const ran = this.plan.calls.slice(this.data.callMark ?? 0);
  assert.equal(ran.length, 0, `expected no handler to run; ran: ${ran.length} (${[...new Set(ran.map((c) => c.operation))].join(', ')})`);
  if (this.data.sentWrites) assert.equal(await this.countIn('notes'), 0, 'a note was added');
});

Then('no note was added', async function (this: FrameworkWorld) {
  const before = this.data.notesBefore ?? 0;
  assert.equal(await this.countIn('notes'), before, 'the notes table changed');
});

Then('the result is not found', function (this: FrameworkWorld) {
  if (this.outcome) return assertNotFoundOutcome(this.outcome);
  assertNotFound(this.lastResponse());
});

/** "the caller gets ..." in every form the cases use: the surface's own answer (support/surface-outcomes.ts), or GraphQL's. */
Then(/^the caller gets (.+)$/, function (this: FrameworkWorld, answer: string) {
  let m: RegExpMatchArray | null;
  if ((m = answer.match(/^(.+) or a closed connection$/))) {
    const sent = this.data.sent;
    assert.ok(sent, 'no request was sent');
    if (sent.closed) {
      this.log(`The caller got a closed connection (${sent.closed}).`);
      return;
    }
    this.log(`The caller got an answer: ${sent.response.status} ${sent.response.text.slice(0, 300)}`);
    const wanted = m[1]!;
    if (/^\d{3}$/.test(wanted)) assert.equal(sent.response.status, Number(wanted), `expected ${wanted} or a closed connection: ${this.describe(sent.response)}`);
    // A Connect code, read from the Connect protocol's error body.
    else if (/^[a-z]+(_[a-z]+)*$/.test(wanted)) assert.equal(sent.response.json?.code, wanted, `expected ${wanted} or a closed connection: ${this.describe(sent.response)}`);
    else assert.fail(`cannot check the answer "${wanted}"`);
    return;
  }
  if (answer === 'its result') {
    // jsonrpc.method-per-operation: the reply carries the call's id and the operation's result.
    const expected = this.data.expected as { id: unknown; result: Record<string, unknown> } | undefined;
    assert.ok(expected, 'no expected result was recorded');
    const o = this.outcome;
    assert.ok(o, 'no call was made');
    assertRanOutcome(o);
    const json = o.response?.json;
    assert.equal(json?.jsonrpc, '2.0', showOutcome(o));
    assert.equal(json?.id, expected.id, showOutcome(o));
    for (const [k, v] of Object.entries(expected.result)) assert.deepEqual(json.result?.[k], v, `result.${k}: ${showOutcome(o)}`);
    return;
  }
  if (this.outcome && this.outcome.surface !== 'GraphQL') {
    if (assertAnswer(this.outcome, answer)) return;
    return 'pending';
  }
  const r = this.lastResponse();
  if ((m = answer.match(/^(\d{3})$/)) || (m = answer.match(/^HTTP (\d{3})$/))) {
    assert.equal(r.status, Number(m[1]), this.describe(r));
    return;
  }
  if ((m = answer.match(/^(\d{3}) and a bad-input error$/))) {
    assert.equal(r.status, Number(m[1]), this.describe(r));
    assert.ok(codesOf(r).includes('BAD_USER_INPUT'), `expected a BAD_USER_INPUT error: ${this.describe(r)}`);
    return;
  }
  if ((m = answer.match(/^(\w+) in the payload's errors$/))) {
    assert.equal(r.status, 200, this.describe(r));
    const [payload] = Object.values((r.json?.data ?? {}) as Record<string, any>);
    assert.ok(payload?.errors?.some((e: any) => e.__typename === m![1]), `expected ${m[1]} in the payload's errors: ${this.describe(r)}`);
    assert.equal(errorsOf(r).length, 0, `expected no top-level error: ${this.describe(r)}`);
    return;
  }
  switch (answer) {
    case 'a top-level error and no data':
      assert.ok(errorsOf(r).length > 0, `expected a top-level error: ${this.describe(r)}`);
      assert.ok(r.json?.data == null, `expected no data: ${this.describe(r)}`);
      assert.ok(codesOf(r).includes('BAD_USER_INPUT'), `expected the bad-input code: ${this.describe(r)}`);
      return;
    case 'a top-level PERMISSION_DENIED error':
      assertTopLevel(r, 'PERMISSION_DENIED');
      return;
    case 'a top-level unexpected error':
      assertInternal(r);
      return;
    default:
      return 'pending';
  }
});
