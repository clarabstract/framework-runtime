import path from 'node:path';

const DEFAULT_REQUIREMENTS_DIR = path.resolve(import.meta.dirname, '../spec/requirements');
const requirementsDir = (process.env.REQUIREMENTS_DIR ?? DEFAULT_REQUIREMENTS_DIR).replace(/\\/g, '/').replace(/\/+$/, '');

// Feature files named on the command line, if any. Their parent folder names are the areas.
const cliFeatures = process.argv.slice(2).filter((a) => a.endsWith('.feature'));
const cliAreas = new Set(cliFeatures.map((f) => path.basename(path.dirname(path.resolve(f)))));
const area = process.env.AREA ?? (cliAreas.size === 1 ? [...cliAreas][0] : undefined);

const stepGlobs = area
  ? ['steps/shared/**/*.ts', `steps/${area}/**/*.ts`]
  : ['steps/**/*.ts'];

export default {
  // Used only when no feature file is given on the command line.
  paths: [area ? `${requirementsDir}/${area}/**/*.feature` : `${requirementsDir}/**/*.feature`],
  import: ['support/**/*.ts', ...stepGlobs],
  format: ['progress-bar'],
};
