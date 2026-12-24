// Stands between the setup's own OpenTofu runner and the real `tofu`, so that a run ends at the plan:
//   init   takes the providers from a folder on this computer, and never from a registry
//   plan   gets a proxy nobody answers at, so a provider that tried its vendor would fail
//   show   also goes to the log, which is what the tests read
//   providers schema   only reads the providers themselves
//   apply  does nothing
// Any other command is refused.
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import path from 'node:path';

const [program, providers, work, ...args] = process.argv.slice(2);
const command = args[0];
if (command === 'apply') process.exit(0);
if (!['version', 'init', 'plan', 'show', 'providers'].includes(command)) {
  console.error(`The tests don't run tofu ${command}.`);
  process.exit(1);
}
const settings = path.join(work, 'tofu.tfrc');
writeFileSync(settings, `provider_installation {\n  filesystem_mirror {\n    path = ${JSON.stringify(providers.replaceAll('\\', '/'))}\n  }\n}\n`);
const nowhere = 'http://127.0.0.1:9';
const env = { ...process.env, TF_CLI_CONFIG_FILE: settings, HTTPS_PROXY: nowhere, HTTP_PROXY: nowhere, NO_PROXY: '', no_proxy: '' };
delete env.TF_PLUGIN_CACHE_DIR;
const { status, stdout, stderr } = spawnSync(program, args, { env, encoding: 'utf8', maxBuffer: 1 << 28, windowsHide: true });
if (command === 'show') writeFileSync(path.join(work, 'plan.json'), stdout);
process.stdout.write(stdout ?? '');
process.stderr.write(stderr ?? '');
process.exitCode = status ?? 1;
