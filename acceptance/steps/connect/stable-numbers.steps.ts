// connect.stable-numbers: the contract generator (connect-surface-contract) run as a service author
// runs it, on one folder whose schema changes between runs; the lock file stays where it wrote it.
import { Given, Then, When } from '@cucumber/cucumber';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import type { FrameworkWorld } from '../../support/world.ts';
import { GENERATOR, writeSource } from '../../support/connect-contract.ts';
import { entitySpecsFor } from '../../support/service-definition.ts';

const run = promisify(execFile);
const WORK_ROOT = path.resolve(import.meta.dirname, '..', '..', '.pgdata', 'tmp', 'stable-numbers');

interface Built {
  proto: string;
  lock: string;
}

interface ContractState {
  dir: string;
  fields: [string, string][];
  enumValues: string[] | undefined;
  builds: Built[];
}

const state = (world: FrameworkWorld): ContractState => world.data.contract as ContractState;

function schemaText(s: ContractState): string {
  const fields = [...s.fields, ...(s.enumValues ? [['stage', 'Stage'] as [string, string]] : [])];
  return `schema {
  query: Query
}

enum Role {
  CHAT
}
${s.enumValues ? `\nenum Stage {\n${s.enumValues.map((v) => `  ${v}`).join('\n')}\n}\n` : ''}
type Item @spec(path: "entities.item") {
${fields.map(([n, t]) => `  ${n}: ${t}`).join('\n')}
}

type Query {
  item(id: ID!): Item @allow(roles: [CHAT])
}
`;
}

/** Writes the schema and runs the generator in the scenario's folder, as `npx connect-surface-contract` would. */
async function build(world: FrameworkWorld): Promise<Built> {
  const s = state(world);
  const schema = schemaText(s);
  const source = await writeSource(s.dir, { name: 'stable', schema, entitySpecs: Object.values(entitySpecsFor(schema)).map((e) => JSON.stringify(e)) });
  try {
    await run(process.execPath, [
      GENERATOR,
      ...source,
      '--package', 'stable.v1',
      '--service', 'StableService',
      '--out', path.join(s.dir, 'proto', 'stable.proto'),
    ], { cwd: s.dir });
  } catch (error: any) {
    throw new Error(`connect-surface-contract refused the schema: ${(error.stderr || error.message).trim()}\n${schemaText(s)}`);
  }
  const built = {
    proto: await fs.readFile(path.join(s.dir, 'proto', 'stable.proto'), 'utf8'),
    lock: await fs.readFile(path.join(s.dir, 'proto', 'stable.proto.lock.json'), 'utf8'),
  };
  s.builds.push(built);
  world.log(`Contract ${s.builds.length}:\n${built.proto}`);
  return built;
}

interface Block {
  fields: Map<string, number>;
  reservedNumbers: Set<number>;
  reservedNames: Set<string>;
}

/** A top-level or nested `message <name> {` or `enum <name> {` block of a .proto, its fields and reserved lines. */
function block(proto: string, kind: 'message' | 'enum', name: string): Block {
  const lines = proto.split('\n');
  const start = lines.findIndex((l) => new RegExp(`^\\s*${kind} ${name} \\{\\s*$`).test(l));
  assert.ok(start >= 0, `no ${kind} ${name} in the contract:\n${proto}`);
  const out: Block = { fields: new Map(), reservedNumbers: new Set(), reservedNames: new Set() };
  let depth = 0;
  for (let i = start; i < lines.length; i++) {
    const line = lines[i]!.replace(/\/\/.*$/, '');
    const opens = (line.match(/\{/g) ?? []).length;
    const closes = (line.match(/\}/g) ?? []).length;
    if (depth === 1) {
      let m: RegExpMatchArray | null;
      if ((m = line.match(/^\s*reserved\s+(.+);\s*$/))) {
        for (const part of m[1]!.split(',').map((p) => p.trim())) {
          let r: RegExpMatchArray | null;
          if ((r = part.match(/^"(.+)"$/))) out.reservedNames.add(r[1]!);
          else if ((r = part.match(/^(\d+)\s+to\s+(\d+|max)$/))) {
            const hi = r[2] === 'max' ? Number(r[1]) + 1000 : Number(r[2]);
            for (let n = Number(r[1]); n <= hi; n++) out.reservedNumbers.add(n);
          } else if (/^\d+$/.test(part)) out.reservedNumbers.add(Number(part));
        }
      } else if (kind === 'message' && (m = line.match(/^\s*(?:repeated\s+|optional\s+)?[\w.]+\s+(\w+)\s*=\s*(\d+)/))) out.fields.set(m[1]!, Number(m[2]));
      else if (kind === 'enum' && (m = line.match(/^\s*(\w+)\s*=\s*(\d+)/))) out.fields.set(m[1]!, Number(m[2]));
    }
    depth += opens - closes;
    if (i > start && depth === 0) break;
  }
  return out;
}

/** The item's message: the `item` query's response, which is the Item itself. */
const itemMessage = (b: Built) => block(b.proto, 'message', 'ItemResponse');
const stageEnum = (b: Built) => block(b.proto, 'enum', 'Stage');
const enumField = (value: string) => `STAGE_${value}`;

Given('a contract built from a schema whose item has id, title, kind', async function (this: FrameworkWorld) {
  const dir = path.join(WORK_ROOT, `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  await fs.mkdir(path.join(dir, 'proto'), { recursive: true });
  this.cleanups.push(() => fs.rm(dir, { recursive: true, force: true }));
  this.data.contract = { dir, fields: [['id', 'ID!'], ['title', 'String!'], ['kind', 'String!']], enumValues: undefined, builds: [] } satisfies ContractState;
  const b = await build(this);
  assert.deepEqual([...itemMessage(b).fields.keys()].sort(), ['id', 'kind', 'title']);
});

const before = (world: FrameworkWorld) => state(world).builds.at(-2)!;
const after = (world: FrameworkWorld) => state(world).builds.at(-1)!;

/** Every number a block uses or reserves, in every build so far but the last. */
function usedBefore(world: FrameworkWorld, of: (b: Built) => Block): Set<number> {
  const used = new Set<number>();
  for (const b of state(world).builds.slice(0, -1)) {
    let x: Block;
    try {
      x = of(b);
    } catch {
      continue; // a build before the block existed
    }
    for (const n of x.fields.values()) used.add(n);
    for (const n of x.reservedNumbers) used.add(n);
  }
  return used;
}

When('a status field is added to the item and the contract rebuilt', async function (this: FrameworkWorld) {
  state(this).fields.push(['status', 'String']);
  await build(this);
});

Then('id, title and kind keep their numbers', function (this: FrameworkWorld) {
  const a = itemMessage(before(this));
  const b = itemMessage(after(this));
  for (const f of ['id', 'title', 'kind']) assert.equal(b.fields.get(f), a.fields.get(f), `${f} was ${a.fields.get(f)}, is ${b.fields.get(f)}`);
});

Then('status gets a number none of them had', function (this: FrameworkWorld) {
  const n = itemMessage(after(this)).fields.get('status');
  assert.ok(n !== undefined, 'no status field');
  assert.ok(!usedBefore(this, itemMessage).has(n), `status got ${n}, already used: ${[...usedBefore(this, itemMessage)].join(', ')}`);
});

When('kind is removed and the contract rebuilt', async function (this: FrameworkWorld) {
  const s = state(this);
  s.fields = s.fields.filter(([n]) => n !== 'kind');
  await build(this);
});

Then("kind's number and name are reserved in the item message", function (this: FrameworkWorld) {
  const was = itemMessage(before(this)).fields.get('kind')!;
  const b = itemMessage(after(this));
  assert.ok(!b.fields.has('kind'), 'kind is still a field');
  assert.ok(b.reservedNumbers.has(was), `${was} is not reserved:\n${after(this).proto}`);
  assert.ok(b.reservedNames.has('kind'), `"kind" is not reserved:\n${after(this).proto}`);
});

When('title is renamed to name and the contract rebuilt', async function (this: FrameworkWorld) {
  const s = state(this);
  s.fields = s.fields.map(([n, t]) => (n === 'title' ? ['name', t] : [n, t]));
  await build(this);
});

Then('name gets a new number', function (this: FrameworkWorld) {
  const n = itemMessage(after(this)).fields.get('name');
  assert.ok(n !== undefined, 'no name field');
  assert.ok(!usedBefore(this, itemMessage).has(n), `name got ${n}, already used`);
});

Then("title's number and name are reserved", function (this: FrameworkWorld) {
  const was = itemMessage(before(this)).fields.get('title')!;
  const b = itemMessage(after(this));
  assert.ok(b.reservedNumbers.has(was), `${was} is not reserved:\n${after(this).proto}`);
  assert.ok(b.reservedNames.has('title'), `"title" is not reserved:\n${after(this).proto}`);
});

When("the item's fields are reordered in the schema", async function (this: FrameworkWorld) {
  const s = state(this);
  s.fields = [s.fields[2]!, s.fields[0]!, s.fields[1]!];
  await build(this);
});

When('the contract is rebuilt from the same schema', async function (this: FrameworkWorld) {
  await build(this);
});

Then(/^(?:the rebuilt contract and lock file are unchanged|the contract and the lock file are byte for byte the same)$/, function (this: FrameworkWorld) {
  const a = before(this);
  const b = after(this);
  assert.equal(Buffer.compare(Buffer.from(b.proto), Buffer.from(a.proto)), 0, `the contract changed:\n--- before\n${a.proto}\n--- after\n${b.proto}`);
  assert.equal(Buffer.compare(Buffer.from(b.lock), Buffer.from(a.lock)), 0, `the lock file changed:\n--- before\n${a.lock}\n--- after\n${b.lock}`);
});

Given('an enum with the values NEW, SEARCHING and OBTAINED', async function (this: FrameworkWorld) {
  state(this).enumValues = ['NEW', 'SEARCHING', 'OBTAINED'];
  const b = await build(this);
  assert.deepEqual([...stageEnum(b).fields.keys()].filter((k) => !k.endsWith('_UNSPECIFIED')).sort(), ['STAGE_NEW', 'STAGE_OBTAINED', 'STAGE_SEARCHING']);
});

When('ARCHIVED is inserted before SEARCHING and the contract rebuilt', async function (this: FrameworkWorld) {
  state(this).enumValues = ['NEW', 'ARCHIVED', 'SEARCHING', 'OBTAINED'];
  await build(this);
});

Then('NEW, SEARCHING and OBTAINED keep their numbers', function (this: FrameworkWorld) {
  const a = stageEnum(before(this));
  const b = stageEnum(after(this));
  for (const v of ['NEW', 'SEARCHING', 'OBTAINED']) assert.equal(b.fields.get(enumField(v)), a.fields.get(enumField(v)), `${v} was ${a.fields.get(enumField(v))}, is ${b.fields.get(enumField(v))}`);
});

Then('ARCHIVED gets a number none of them had', function (this: FrameworkWorld) {
  const n = stageEnum(after(this)).fields.get(enumField('ARCHIVED'));
  assert.ok(n !== undefined, `no ARCHIVED value:\n${after(this).proto}`);
  assert.ok(!usedBefore(this, stageEnum).has(n), `ARCHIVED got ${n}, already used`);
});

When('SEARCHING is removed from the enum and the contract rebuilt', async function (this: FrameworkWorld) {
  // The example names no enum of its own: it is the enum of the example before it, NEW, SEARCHING and OBTAINED.
  if (!state(this).enumValues) {
    state(this).enumValues = ['NEW', 'SEARCHING', 'OBTAINED'];
    await build(this);
  }
  state(this).enumValues = ['NEW', 'OBTAINED'];
  await build(this);
});

Then('its number and name are reserved in the enum', function (this: FrameworkWorld) {
  const was = stageEnum(before(this)).fields.get(enumField('SEARCHING'))!;
  const b = stageEnum(after(this));
  assert.ok(!b.fields.has(enumField('SEARCHING')), 'SEARCHING is still a value');
  assert.ok(b.reservedNumbers.has(was), `${was} is not reserved:\n${after(this).proto}`);
  // The value's name in the contract is STAGE_SEARCHING (protobuf's enum value names share one scope).
  assert.ok(b.reservedNames.has(enumField('SEARCHING')) || b.reservedNames.has('SEARCHING'), `SEARCHING's name is not reserved:\n${after(this).proto}`);
});
