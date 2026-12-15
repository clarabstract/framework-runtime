import { Then, When } from '@cucumber/cucumber';
import assert from 'node:assert/strict';
import { describeError, type GuardWorld } from '../support/world.ts';

When('the service starts', async function (this: GuardWorld) {
  await this.start();
});

Then('it starts', function (this: GuardWorld) {
  assert.ok(this.started, 'the wall check was not run');
  assert.equal(this.startError, undefined, `expected the wall check to pass; it refused: ${(this.startError as Error)?.message}`);
});

// To the guard, an operation that fails is a tenant transaction that rejects. Turning that into each
// surface's internal error is the runner's and the surfaces' part.
Then('the call fails as an internal error', function (this: GuardWorld) {
  assert.ok(this.called, 'no call was made');
  assert.ok(this.callError instanceof Error, `expected the tenant transaction to reject; it resolved with ${JSON.stringify(this.callResult)}`);
  this.log(`Rejected with ${describeError(this.callError)}`);
});
