import { After } from '@cucumber/cucumber';
import assert from 'node:assert/strict';
import type { AdminPage } from '../../support/admin/admin-page.ts';
import type { FrameworkWorld } from '../../support/world.ts';

// A call that can't be told apart from another would make "it was sent once" or "not at all" mean nothing.
After(function (this: FrameworkWorld) {
  const admin: AdminPage | undefined = this.data.admin;
  if (admin) assert.deepEqual(admin.unknownCalls, [], 'a call named no document the service described');
});
