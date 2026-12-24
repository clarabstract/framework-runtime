import { After } from '@cucumber/cucumber';
import assert from 'node:assert/strict';
import type { FrameworkWorld } from '../../support/world.ts';

After(function (this: FrameworkWorld) {
  assert.deepEqual(this.data.tried ?? [], [], 'something tried to reach another host');
});
