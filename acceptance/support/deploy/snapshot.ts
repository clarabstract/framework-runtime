// The package under test, service-deployment-setup, as its last commit has it: another session may be working in
// its folder. Its own tests run from the TypeScript source, and so do these. Its fakes of Auth0, Google Cloud,
// Neon, the registries and OpenTofu come from the same commit.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { clusterPort } from '../cluster.ts';

const ACCEPTANCE_ROOT = path.resolve(import.meta.dirname, '../..');
export const PACKAGE = path.resolve(ACCEPTANCE_ROOT, '../../../packages/service-deployment-setup');
const SNAPSHOTS = path.join(ACCEPTANCE_ROOT, '.pgdata', 'service-deployment-setup');

export interface Snapshot {
  commit: string;
  folder: string;
  /** Imports one of the snapshot's own files. */
  load(file: string): Promise<any>;
}

function run(program: string, args: string[], cwd: string): string {
  const { status, stdout, stderr, error } = spawnSync(program, args, { cwd, encoding: 'utf8', windowsHide: true });
  if (status !== 0) throw new Error(`${program} ${args.join(' ')} failed: ${error?.message ?? stderr}`);
  return stdout.trim();
}

let taken: Snapshot | undefined;

export function snapshot(): Snapshot {
  if (taken) return taken;
  const commit = run('git', ['rev-parse', 'HEAD'], PACKAGE);
  const folder = path.join(SNAPSHOTS, commit.slice(0, 12));
  if (!fs.existsSync(folder)) {
    // Made beside its place and then moved there, so that a run cut short leaves no half of one.
    const making = `${folder}.${process.pid}`;
    fs.mkdirSync(making, { recursive: true });
    run('git', ['archive', '--format=tar', `--output=${path.join(making, 'archive.tar')}`, commit], PACKAGE);
    run('tar', ['-xf', 'archive.tar'], making);
    fs.rmSync(path.join(making, 'archive.tar'));
    // Its dependencies as they are installed for the package now.
    fs.symlinkSync(path.join(PACKAGE, 'node_modules'), path.join(making, 'node_modules'), 'junction');
    fs.renameSync(making, folder);
  }
  // The fakes find the Postgres cluster by this.
  process.env.PG_TEST_CLUSTER = JSON.stringify({ port: clusterPort(), dataDir: '' });
  taken = { commit, folder, load: (file) => import(pathToFileURL(path.join(folder, file)).href) };
  return taken;
}
