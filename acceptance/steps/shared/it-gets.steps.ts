// The one "it gets ..." step: asks each area's registered handler in turn (support/it-gets.ts).
import { Then } from '@cucumber/cucumber';
import assert from 'node:assert/strict';
import type { FrameworkWorld } from '../../support/world.ts';
import type { Seeded } from '../../support/seed.ts';
import { assertRan } from '../../support/outcomes.ts';
import { assertRanOutcome, resultList, showOutcome } from '../../support/surface-outcomes.ts';
import { IT_GETS, registerItGets } from '../../support/it-gets.ts';

// auth.caller-from-token, mcp.tool-per-operation: "it gets G's item only".
registerItGets(function (this: FrameworkWorld, what: string) {
  const m = what.match(/^(\w)'s item only$/);
  if (!m) return 'pending';
  const mine = (this.data.items as Record<string, Seeded[]>)[m[1]!]!;
  if (this.outcome) {
    assertRanOutcome(this.outcome);
    assert.deepEqual(resultList(this.outcome, 'items').map((i: { id: string }) => i.id), mine.map((i) => i.wire), showOutcome(this.outcome));
    return undefined;
  }
  const r = this.lastResponse();
  assertRan(r);
  assert.deepEqual((r.json.data.items as { id: string }[]).map((i) => i.id), mine.map((i) => i.wire), this.describe(r));
  return undefined;
});

Then(/^it gets (?!none$)(.+)$/, async function (this: FrameworkWorld, what: string) {
  for (const handler of IT_GETS) {
    const result = await handler.call(this, what);
    if (result !== 'pending') return result;
  }
  return 'pending';
});
