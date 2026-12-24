// The values the stub's Actions go by are write-only in the real configuration, so no plan shows them, and in the
// fake tenant they come from a table written by hand. This reads infra/auth0/main.tf for what each is given there,
// works it out from the variables the setup passed, and holds the fake tenant's values to it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { Deployment } from './deployment.ts';
import { snapshot } from './snapshot.ts';

/** The names and expressions one Action gets, as main.tf has them. */
export function valuesInConfiguration(source: string, action: string): Record<string, string> {
  const block = new RegExp(`^resource "auth0_action" "${action}" \\{\\n([\\s\\S]*?)^\\}`, 'm').exec(source)?.[1];
  assert.ok(block, `main.tf has no Action ${action}`);
  const values: Record<string, string> = {};
  const plain = /^ {2}secrets_wo \{\s*name\s*=\s*"(\w+)"\s*value\s*=\s*(\S+)\s*\}/gm;
  for (const [, name, value] of block.matchAll(plain)) values[name!] = value!;
  const blocks = block.match(/^ {2}secrets_wo \{/gm)?.length ?? 0;
  const dynamic = /^ {2}dynamic "secrets_wo" \{\s*for_each = local\.admin_secrets\s*content \{\s*name\s*=\s*secrets_wo\.key\s*value\s*=\s*secrets_wo\.value\s*\}\s*\}/m.test(block);
  if (dynamic) {
    const admin = /^ {2}admin_secrets = var\.admin_ui && var\.admin_told \? \{ (.+) \} : \{\}$/m.exec(source)?.[1];
    assert.ok(admin, 'main.tf gives the admin page\'s values in a way this can\'t read');
    for (const pair of admin.split(', ')) {
      const [name, value] = pair.split(' = ') as [string, string];
      values[name] = value;
    }
  }
  const read = blocks + (dynamic ? 2 : 0);
  assert.equal(Object.keys(values).length, read, `some of what ${action} is given can't be read`);
  assert.equal(block.includes('dynamic "'), dynamic);
  return values;
}

export function assertStubIsToldAsConfigured(d: Deployment): void {
  const source = fs.readFileSync(path.join(snapshot().folder, 'infra/auth0/main.tf'), 'utf8').replaceAll('\r\n', '\n');
  const { auth0, tofu, name } = d.w;
  const variables = tofu.runs.findLast((r: any) => r.root === 'auth0')?.variables;
  assert.ok(variables, 'the setup never ran OpenTofu for auth0');
  assert.ok(variables.admin_ui && variables.admin_told, 'the stub was never told of the admin page');
  const valueOf = (expression: string): string => {
    const variable = /^var\.(\w+)$/.exec(expression)?.[1];
    if (variable !== undefined) return variables[variable];
    if (expression === 'auth0_client.script.id') return d.appId('script');
    if (expression === 'auth0_client.admin[0].id') return d.appId('admin');
    throw new Error(`main.tf gives the stub ${expression}, which this can't work out`);
  };
  for (const [action, suffix] of [['post_login', 'post-login'], ['credentials_exchange', 'credentials-exchange']] as const) {
    const configured = Object.fromEntries(Object.entries(valuesInConfiguration(source, action)).map(([key, expression]) => [key, valueOf(expression)]));
    const installed = auth0.actions.find((a: any) => a.name === `${name}-${suffix}`);
    assert.ok(installed, `there is no Action ${name}-${suffix}`);
    assert.deepEqual({ ...auth0.actionSecrets.get(installed.id) }, configured, `what ${suffix} is told`);
  }
}
