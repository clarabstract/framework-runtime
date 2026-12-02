import { AfterAll, After, Before, BeforeAll, Status } from '@cucumber/cucumber';
import path from 'node:path';
import { startCluster, stopCluster } from './cluster.ts';
import type { FrameworkWorld } from './world.ts';

/**
 * Areas skipped whole: every scenario in them ends skipped with this reason.
 * To take an area on, delete its line here and write its steps in steps/<area>/.
 * NOT_BUILT_FILES does the same for one feature file, keyed '<area>/<file name without .feature>'.
 */
const NOT_BUILT_AREAS: Record<string, string> = {
};
const NOT_BUILT_FILES: Record<string, string> = {};

/**
 * Areas whose scenarios end pending, with this reason: they need something that isn't there to run against,
 * and must not be faked with a stand-in.
 */
const PENDING_AREAS: Record<string, string> = {};

BeforeAll({ timeout: 300_000 }, async function () {
  await startCluster();
});

AfterAll({ timeout: 120_000 }, async function () {
  await stopCluster();
});

Before(function (this: FrameworkWorld, { pickle }) {
  const file = pickle.uri.replace(/\\/g, '/');
  const area = path.posix.basename(path.posix.dirname(file));
  const key = `${area}/${path.posix.basename(file, '.feature')}`;
  const missing = NOT_BUILT_FILES[key] ?? NOT_BUILT_AREAS[area];
  if (missing) return this.notBuilt(missing);
  const pending = PENDING_AREAS[area];
  if (pending) {
    this.log(`Pending: needs ${pending}`);
    return 'pending';
  }
  return undefined;
});

After({ timeout: 60_000 }, async function (this: FrameworkWorld, { result }) {
  for (const cleanup of this.cleanups.reverse()) {
    try {
      await cleanup();
    } catch {
      // A cleanup failing must not hide the scenario's own result.
    }
  }
  if (result?.status === Status.FAILED && this.plan.log.length) {
    this.log(`Service log:\n${this.plan.log.map((e) => `${e.level}: ${e.message}`).join('\n')}`);
  }
});
