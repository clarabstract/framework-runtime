// One embedded PostgreSQL cluster per run: a fresh data dir and port, started
// in BeforeAll and stopped with pg_ctl in AfterAll. Each scenario gets its own
// database.
import path from 'node:path';
import fs from 'node:fs/promises';
import net from 'node:net';
import { spawn } from 'node:child_process';
import postgres from 'postgres';

const ACCEPTANCE_ROOT = path.resolve(import.meta.dirname, '..');
// startCluster stops whatever an earlier run left in this folder, so two runs at once need a folder each.
const DATA_ROOT = path.resolve(ACCEPTANCE_ROOT, process.env.ACCEPTANCE_DATA_ROOT ?? '.pgdata');
const TEMP_DIR = path.join(DATA_ROOT, 'tmp');

/** Cluster-wide logins. Each one's password is its name. */
export const ROLES = {
  superuser: 'postgres',
  owner: 'table_owner',
  service: 'service_login',
} as const;

const ROLES_SQL = `
CREATE ROLE ${ROLES.owner} LOGIN PASSWORD '${ROLES.owner}' NOSUPERUSER NOBYPASSRLS;
CREATE ROLE ${ROLES.service} LOGIN PASSWORD '${ROLES.service}' NOSUPERUSER NOBYPASSRLS;
`;

interface Running {
  pg: { stop(): Promise<void>; process?: { once(event: 'exit', fn: () => void): void } };
  port: number;
  dataDir: string;
  pgCtl: string;
}

let running: Running | undefined;

/** Server log lines, kept only while a capture is open. */
let captures: string[][] = [];

export function captureServerLog(): { lines: string[]; stop(): string[] } {
  const lines: string[] = [];
  captures.push(lines);
  return {
    lines,
    stop() {
      captures = captures.filter((c) => c !== lines);
      return lines;
    },
  };
}

function onServerLog(message: unknown): void {
  if (captures.length === 0) return;
  for (const line of String(message).split(/\r?\n/)) {
    if (line.trim() === '') continue;
    for (const c of captures) c.push(line);
  }
}

async function freePort(): Promise<number> {
  const server = net.createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  if (address === null || typeof address === 'string') throw new Error('no port');
  return address.port;
}

function run(cmd: string, args: string[]): Promise<{ code: number | null; out: string }> {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { windowsHide: true });
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (out += d));
    child.on('close', (code) => resolve({ code, out }));
  });
}

async function pgCtlPath(): Promise<string> {
  const bin = (await import('@embedded-postgres/windows-x64')) as unknown as { pg_ctl: string };
  return bin.pg_ctl;
}

/** Stops clusters a crashed earlier run left behind, then removes their data dirs. */
async function cleanEarlierRuns(pgCtl: string): Promise<void> {
  const entries = await fs.readdir(DATA_ROOT, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    if (!entry.isDirectory() || !entry.name.startsWith('run-')) continue;
    const dir = path.join(DATA_ROOT, entry.name);
    const hasPid = await fs.stat(path.join(dir, 'postmaster.pid')).then(() => true, () => false);
    if (hasPid) await run(pgCtl, ['stop', '-D', dir, '-m', 'immediate', '-w', '-t', '30']);
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}

export async function startCluster(): Promise<void> {
  await fs.mkdir(TEMP_DIR, { recursive: true });
  // embedded-postgres writes a password file to os.tmpdir() during initdb.
  process.env.TEMP = TEMP_DIR;
  process.env.TMP = TEMP_DIR;
  const pgCtl = await pgCtlPath();
  await cleanEarlierRuns(pgCtl);
  const { default: EmbeddedPostgres } = await import('embedded-postgres');
  const port = await freePort();
  const dataDir = path.join(DATA_ROOT, `run-${Date.now()}`);
  const startup: string[] = [];
  const pg = new EmbeddedPostgres({
    databaseDir: dataDir,
    port,
    user: ROLES.superuser,
    password: ROLES.superuser,
    authMethod: 'scram-sha-256',
    persistent: true,
    initdbFlags: ['--encoding=UTF8', '--no-sync'],
    postgresFlags: [
      '-c', 'listen_addresses=127.0.0.1',
      '-c', 'fsync=off',
      '-c', 'synchronous_commit=off',
      '-c', 'full_page_writes=off',
      '-c', 'max_connections=400',
      // database|user| prefix so a scenario can pick out its own service's statements.
      '-c', 'log_line_prefix=%d|%u|',
    ],
    onLog: (m: unknown) => {
      if (!running) startup.push(String(m));
      onServerLog(m);
    },
    onError: (m: unknown) => startup.push(`[error] ${String(m)}`),
  });
  try {
    await pg.initialise();
    await pg.start();
  } catch (error) {
    console.error(startup.join('\n'));
    throw error;
  }
  running = { pg: pg as never, port, dataDir, pgCtl };
  const su = superuserPool('postgres');
  try {
    await su.unsafe(ROLES_SQL);
  } finally {
    await su.end();
  }
}

/** Stops the cluster with the bundled pg_ctl, then removes its data dir. */
export async function stopCluster(): Promise<void> {
  if (!running) return;
  const { pg, dataDir, pgCtl } = running;
  running = undefined;
  const child = pg.process;
  const exited = child ? new Promise<void>((resolve) => child.once('exit', resolve)) : Promise.resolve();
  const result = await run(pgCtl, ['stop', '-D', dataDir, '-m', 'fast', '-w', '-t', '30']);
  if (result.code !== 0) {
    console.error(`pg_ctl stop failed (${result.code}): ${result.out}`);
    await pg.stop();
  }
  await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 10_000))]);
  await fs.rm(dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}

export function clusterPort(): number {
  if (!running) throw new Error('The Postgres cluster is not running');
  return running.port;
}

function superuserPool(database: string): postgres.Sql {
  return postgres({ host: '127.0.0.1', port: clusterPort(), user: ROLES.superuser, password: ROLES.superuser, database, max: 1, onnotice: () => {} });
}

/** Runs SQL as the superuser in the cluster's `postgres` database (roles and other cluster-wide objects). */
export async function clusterSql(text: string): Promise<void> {
  const s = superuserPool('postgres');
  try {
    await s.unsafe(text);
  } finally {
    await s.end();
  }
}

export interface TestDatabase {
  readonly name: string;
  /** A superuser pool in this database, for setting up rows and checking what is stored. */
  readonly su: postgres.Sql;
  /** Runs SQL as the table owner in this database, as a migration would. */
  migrate(text: string): Promise<void>;
  /** Runs SQL as the superuser in this database. */
  asSuperuser(text: string): Promise<void>;
  /** A postgres:// URL for a login whose password is its name. */
  url(role: string): string;
  /** A pool for a login whose password is its name. */
  connect(role: string, options?: postgres.Options<Record<string, postgres.PostgresType>>): postgres.Sql;
  drop(): Promise<void>;
}

let counter = 0;

/** A fresh database owned by the table owner. */
export async function createDatabase(): Promise<TestDatabase> {
  const name = `acc_${process.pid}_${++counter}`;
  const admin = superuserPool('postgres');
  try {
    await admin.unsafe(`create database ${name} owner ${ROLES.owner}`);
  } finally {
    await admin.end();
  }
  const port = clusterPort();
  const su = postgres({ host: '127.0.0.1', port, user: ROLES.superuser, password: ROLES.superuser, database: name, max: 2, onnotice: () => {} });
  const pools: postgres.Sql[] = [su];
  const connect = (role: string, options: postgres.Options<Record<string, postgres.PostgresType>> = {}) => {
    const sql = postgres({ host: '127.0.0.1', port, user: role, password: role, database: name, max: 2, onnotice: () => {}, ...options });
    pools.push(sql);
    return sql;
  };
  return {
    name,
    su,
    async migrate(text) {
      const s = postgres({ host: '127.0.0.1', port, user: ROLES.owner, password: ROLES.owner, database: name, max: 1, onnotice: () => {} });
      try {
        await s.unsafe(text);
      } finally {
        await s.end();
      }
    },
    async asSuperuser(text) {
      await su.unsafe(text);
    },
    url: (role) => `postgres://${encodeURIComponent(role)}:${encodeURIComponent(role)}@127.0.0.1:${port}/${name}`,
    connect,
    async drop() {
      await Promise.all(pools.map((p) => p.end({ timeout: 2 }).catch(() => {})));
      const s = superuserPool('postgres');
      try {
        await s.unsafe(`drop database if exists ${name} with (force)`);
      } finally {
        await s.end();
      }
    },
  };
}
