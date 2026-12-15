import { After, AfterAll, BeforeAll } from '@cucumber/cucumber';
import { startCluster, stopCluster } from '../../../support/cluster.ts';
import type { GuardWorld } from './world.ts';

BeforeAll({ timeout: 300_000 }, async function () {
  await startCluster();
});

AfterAll({ timeout: 120_000 }, async function () {
  await stopCluster();
});

After({ timeout: 60_000 }, async function (this: GuardWorld) {
  for (const cleanup of this.cleanups.reverse()) {
    try {
      await cleanup();
    } catch {
      // A cleanup failing must not hide the scenario's own result.
    }
  }
});
