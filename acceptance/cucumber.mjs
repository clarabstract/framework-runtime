import path from 'node:path';

const DEFAULT_REQUIREMENTS_DIR = path.resolve(import.meta.dirname, '../spec/requirements');
const requirementsDir = (process.env.REQUIREMENTS_DIR ?? DEFAULT_REQUIREMENTS_DIR).replace(/\\/g, '/').replace(/\/+$/, '');

// Feature files named on the command line, if any. Their parent folder names are the areas.
const cliFeatures = process.argv.slice(2).filter((a) => /\.feature(:\d+)*$/.test(a));
const cliAreas = new Set(cliFeatures.map((f) => path.basename(path.dirname(path.resolve(f.replace(/(:\d+)+$/, ''))))));
const area = process.env.AREA ?? (cliAreas.size === 1 ? [...cliAreas][0] : undefined);

const stepGlobs = area
  ? ['steps/shared/**/*.ts', `steps/${area}/**/*.ts`]
  : ['steps/**/*.ts'];

const reportName = area ?? (cliFeatures.length ? 'selected' : 'all');

// TARGET names one library to run by itself, with no service: only the requirement files it has a part in,
// with the steps in library/<target>/ in place of steps/ and support/.
const LIBRARY_TARGETS = {
  'pg-tenant-guard': [
    'tenancy/caller-in-transaction',
    'tenancy/one-tenant-per-operation',
    'tenancy/privileged-login-refused',
    'tenancy/unguarded-table-refused',
    'transactions/reads-cannot-write',
  ],
};
const target = process.env.TARGET;
if (target && !LIBRARY_TARGETS[target]) throw new Error(`TARGET must be one of: ${Object.keys(LIBRARY_TARGETS).join(', ')}`);

const library = target && {
  paths: cliFeatures.length ? [] : LIBRARY_TARGETS[target].map((f) => `${requirementsDir}/${f}.feature`),
  import: [`library/${target}/**/*.ts`],
  format: ['progress-bar', `summary:reports/${target}-summary.txt`, `json:reports/${target}.json`],
};

export default library || {
  // Used only when no feature file is given on the command line.
  // A *.draft.feature file is a plan change waiting for approval, so it isn't run.
  paths: cliFeatures.length ? [] : [`${requirementsDir}/${area ? `${area}/` : ''}**/!(*.draft).feature`],
  import: ['support/**/*.ts', ...stepGlobs],
  format: [
    'progress-bar',
    `summary:reports/${reportName}-summary.txt`,
    `json:reports/${reportName}.json`,
  ],
};
