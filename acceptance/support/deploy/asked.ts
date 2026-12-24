// What the setup asks the vendors for, as the real OpenTofu plans it: the setup's own configurations with the
// variables the setup gave them, evaluated with the real providers. Nothing is applied and no vendor is reached
// (tofu-plan-only.mjs). The program and the providers are the ones the package's own tests keep in `.data/tofu`.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { Deployment } from './deployment.ts';
import { PACKAGE, snapshot } from './snapshot.ts';

export type Root = 'auth0' | 'neon' | 'google' | 'cloud-run';

export interface Planned {
  /** The plan's text, as OpenTofu prints it in JSON. */
  text: string;
  /** What is asked for one resource, by its address. */
  resource(address: string): Record<string, any>;
  /** Every resource of a type. */
  all(type: string): { address: string; asked: Record<string, any>; unknown: Record<string, any> }[];
}

const TOOLS = path.join(PACKAGE, '.data', 'tofu');
const PROGRAM = path.join(TOOLS, 'bin', process.platform === 'win32' ? 'tofu.exe' : 'tofu');
const PROVIDERS = path.join(TOOLS, 'service-deployment-setup', 'providers');

/** Stands for the script's secret in a plan. */
export const PLANNED_SECRET = 'planned-script-secret-0123456789-0123456789-0123456789';

export async function asked(d: Deployment, root: Root): Promise<Planned> {
  assert.ok(fs.existsSync(PROGRAM) && fs.existsSync(PROVIDERS), `OpenTofu and its providers aren't in ${TOOLS}: the package's own \`npm test\` puts them there`);
  const { load } = snapshot();
  const [{ OpenTofu }, { Secrets }] = await Promise.all([load('src/infrastructure/open-tofu.ts'), load('src/secrets.ts')]);
  const run = d.w.tofu.runs.findLast((r: any) => r.root === root);
  assert.ok(run, `the setup never ran OpenTofu for ${root}`);
  const work = fs.mkdtempSync(path.join(d.w.folder, `plan-${root}-`));
  const fake = { GOOGLE_OAUTH_ACCESS_TOKEN: 'fake' };
  const tofu = new OpenTofu({
    environment: { ...d.w.environment, LOCALAPPDATA: work },
    secrets: new Secrets(),
    command: [process.execPath, path.join(import.meta.dirname, 'tofu-plan-only.mjs'), PROGRAM, PROVIDERS, work],
    credentials: { auth0: { AUTH0_DOMAIN: 'tenant.example.auth0.com', AUTH0_API_TOKEN: 'fake' }, neon: { NEON_API_KEY: 'fake' }, google: fake, 'cloud-run': fake },
  });
  await tofu.apply({ root, state: path.join(work, 'none.tfstate'), variables: run.variables, ...(root === 'auth0' ? { secrets: { script_secret: PLANNED_SECRET } } : {}) });
  const text = fs.readFileSync(path.join(work, 'plan.json'), 'utf8');
  const changes: any[] = JSON.parse(text).resource_changes;
  const all = (type: string) => changes.filter((c) => c.type === type).map((c) => ({ address: c.address as string, asked: c.change.after, unknown: c.change.after_unknown }));
  return {
    text,
    all,
    resource(address) {
      const found = changes.find((c) => c.address === address);
      assert.ok(found, `the setup's configuration has no ${address}`);
      return found.change.after;
    },
  };
}

/** An attribute whose value a plan leaves open, and which OpenTofu would write to its state once it is known. */
export interface KeptUnseen {
  name: string;
  description: string;
}

interface Block {
  attributes?: Record<string, { sensitive?: boolean; write_only?: boolean; type?: unknown; description?: string }>;
  block_types?: Record<string, { block: Block }>;
}

/** The resources' schemas, as the installed provider gives them. Also only read from this computer. */
function resourceSchemas(d: Deployment, root: Root): Record<string, { block: Block }> {
  const work = fs.mkdtempSync(path.join(d.w.folder, `schema-${root}-`));
  fs.cpSync(path.join(snapshot().folder, 'infra', root), work, { recursive: true });
  const tofu = (...args: string[]): string => {
    const { status, stdout, stderr } = spawnSync(process.execPath, [path.join(import.meta.dirname, 'tofu-plan-only.mjs'), PROGRAM, PROVIDERS, work, ...args], {
      cwd: work, env: { ...d.w.environment, LOCALAPPDATA: work }, encoding: 'utf8', maxBuffer: 1 << 28, windowsHide: true,
    });
    assert.equal(status, 0, `tofu ${args.join(' ')}: ${stderr}`);
    return stdout;
  };
  tofu('init', '-input=false', '-no-color');
  return Object.assign({}, ...Object.values<any>(JSON.parse(tofu('providers', 'schema', '-json')).provider_schemas).map((p) => p.resource_schemas));
}

/**
 * The attributes of the planned resources that the provider marks as sensitive, or that are named like a credential,
 * and whose values the plan doesn't know. A write-only one never gets into the state.
 */
export function keptUnseen(d: Deployment, root: Root, plan: Planned): KeptUnseen[] {
  const schemas = resourceSchemas(d, root);
  const found = new Map<string, KeptUnseen>();
  const walk = (block: Block | undefined, unknown: any, at: string): void => {
    if (!block || !unknown) return;
    for (const value of Array.isArray(unknown) ? unknown : [unknown]) {
      for (const [name, open] of Object.entries<any>(value)) {
        const attribute = block.attributes?.[name];
        if (attribute === undefined) walk(block.block_types?.[name]?.block, open, `${at}.${name}`);
        else if (JSON.stringify(open).includes('true') && !attribute.write_only && (attribute.sensitive || (!['number', 'bool'].includes(attribute.type as string) && /password|secret|token$|_keys?$|private|connection_(uri|string)/.test(name)))) {
          found.set(`${at}.${name}`, { name: `${at}.${name}`, description: attribute.description ?? '' });
        }
      }
    }
  };
  for (const { type, change } of JSON.parse(plan.text).resource_changes) {
    if (type === 'terraform_data') continue;
    assert.ok(schemas[type], `the provider has no ${type}`);
    walk(schemas[type]!.block, change.after_unknown, type);
  }
  return [...found.values()];
}
