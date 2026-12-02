import { Given } from '@cucumber/cucumber';
import assert from 'node:assert/strict';
import { addGuarded } from '../../support/guarded.ts';
import type { FrameworkWorld } from '../../support/world.ts';

// auth.scope-by-effect, idempotency.retry-returns-first-result, mcp.tool-per-operation
Given(/^an operation that is (a query|a write|destructive|an idempotent write)$/, function (this: FrameworkWorld, effect: string) {
  if (effect === 'an idempotent write') {
    addGuarded(this, 'effectOp', 'mutation', this.plan.roles, 'WRITE');
    const op = this.plan.operations.get('effectOp')!;
    op.sdl = op.sdl.replace('@effect(kind: WRITE)', '@effect(kind: WRITE, idempotent: true)');
    assert.ok(op.sdl.includes('idempotent: true'));
  } else if (effect === 'a query') addGuarded(this, 'effectOp', 'query', this.plan.roles);
  else addGuarded(this, 'effectOp', 'mutation', this.plan.roles, effect === 'destructive' ? 'DESTRUCTIVE' : 'WRITE');
});
