// The Connect descriptor a test service needs, made the way a service author
// makes it: connect-surface's contract generator (`connect-surface-contract`)
// writes the .proto from the schema files, then `buf generate` turns it into
// code, whose service descriptor the host is given.
//
// The suite builds a schema per scenario, so contracts are cached by the
// SHA-256 of the schema files' text in `.contracts/<hash>/` (kept between
// runs; delete the folder to start again). A scenario whose schema is already
// there pays nothing; a new one costs one generator run and one buf run.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import type { DescService } from '@bufbuild/protobuf';

const run = promisify(execFile);

const ROOT = path.resolve(import.meta.dirname, '..');
const BIN = path.join(ROOT, 'node_modules', '.bin');
export const CONTRACT_DIR = path.join(ROOT, '.contracts');
export const GENERATOR = path.join(ROOT, 'node_modules', 'connect-surface', 'dist', 'generate', 'cli.js');
const BUF =
  process.platform === 'win32'
    ? path.join(ROOT, 'node_modules', '@bufbuild', `buf-win32-${process.arch}`, 'bin', 'buf.exe')
    : path.join(ROOT, 'node_modules', '@bufbuild', 'buf', 'bin', 'buf');

export const CONNECT_PACKAGE = 'notes.v1';
export const CONNECT_SERVICE = 'NotesService';
/** The path prefix every Connect method of a test service is under. */
export const CONNECT_PREFIX = `/${CONNECT_PACKAGE}.${CONNECT_SERVICE}/`;

const BUF_YAML = 'version: v2\nmodules:\n  - path: proto\n';
const BUF_GEN_YAML = 'version: v2\ninputs:\n  - directory: proto\nplugins:\n  - local: protoc-gen-es\n    out: gen\n    opt: target=js+dts\n';

export interface Contract {
  service: DescService;
  /** The generated module, for its message schemas (`<Name>Schema`). */
  module: Record<string, any>;
  dir: string;
  proto: string;
}

/** Thrown when the generator or buf refuses a schema. */
export class ContractUnavailable extends Error {}

const pending = new Map<string, Promise<Contract>>();
/** ms spent generating contracts this run (cache misses only), and how many. */
export const contractStats = { generated: 0, cached: 0, ms: 0 };

export function contractFor(schemaFiles: readonly string[]): Promise<Contract> {
  return (async () => {
    const texts = await Promise.all(schemaFiles.map((f) => fs.readFile(f, 'utf8')));
    const hash = createHash('sha256');
    for (const t of texts) hash.update(t).update('\0');
    const key = hash.digest('hex').slice(0, 24);
    let p = pending.get(key);
    if (!p) {
      p = load(key, texts);
      pending.set(key, p);
    }
    return p;
  })();
}

async function load(key: string, texts: string[]): Promise<Contract> {
  const dir = path.join(CONTRACT_DIR, key);
  const generated = path.join(dir, 'gen', 'notes_pb.js');
  if (existsSync(generated)) {
    contractStats.cached++;
  } else {
    const start = performance.now();
    const work = `${dir}.${process.pid}.tmp`;
    await fs.rm(work, { recursive: true, force: true });
    await fs.mkdir(path.join(work, 'schema'), { recursive: true });
    const args: string[] = [GENERATOR];
    for (const [i, t] of texts.entries()) {
      const f = path.join(work, 'schema', `${i}.graphql`);
      await fs.writeFile(f, t);
      args.push('--schema', f);
    }
    args.push('--package', CONNECT_PACKAGE, '--service', CONNECT_SERVICE, '--out', path.join(work, 'proto', 'notes.proto'));
    try {
      await run(process.execPath, args, { cwd: work });
    } catch (error: any) {
      throw new ContractUnavailable(`connect-surface-contract refused the schema: ${(error.stderr || error.message).trim()}`);
    }
    await fs.writeFile(path.join(work, 'buf.yaml'), BUF_YAML);
    await fs.writeFile(path.join(work, 'buf.gen.yaml'), BUF_GEN_YAML);
    try {
      await run(BUF, ['generate'], { cwd: work, env: { ...process.env, PATH: `${BIN}${path.delimiter}${process.env.PATH ?? ''}` } });
    } catch (error: any) {
      throw new ContractUnavailable(`buf generate failed: ${(error.stderr || error.message).trim()}`);
    }
    await fs.rm(dir, { recursive: true, force: true });
    await fs.rename(work, dir);
    contractStats.generated++;
    contractStats.ms += performance.now() - start;
  }
  const module = (await import(pathToFileURL(generated).href)) as Record<string, any>;
  const service = module[CONNECT_SERVICE] as DescService | undefined;
  if (!service) throw new ContractUnavailable(`the generated code has no ${CONNECT_SERVICE}`);
  return { service, module, dir, proto: await fs.readFile(path.join(dir, 'proto', 'notes.proto'), 'utf8') };
}
