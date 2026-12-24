// The framework packages are file: dependencies installed as copies (install-links=true in .npmrc), and
// npm doesn't refresh a copy when only the package's files change. So:
//   node scripts/refresh-packages.ts          removes the copies, runs npm install, then checks
//   node scripts/refresh-packages.ts check    fails if a copy's dist differs from its package's dist
import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')) as { devDependencies: Record<string, string> };
const packages = Object.entries(manifest.devDependencies)
  .filter(([, spec]) => spec.startsWith('file:'))
  .map(([name, spec]) => ({ name, source: path.resolve(root, spec.slice('file:'.length)), copy: path.join(root, 'node_modules', name) }));

function digest(dir: string): string | null {
  if (!fs.existsSync(dir)) return null;
  const hash = createHash('sha256');
  const walk = (d: string): void => {
    for (const name of fs.readdirSync(d).sort()) {
      const p = path.join(d, name);
      if (fs.statSync(p).isDirectory()) walk(p);
      else hash.update(path.relative(dir, p)).update(fs.readFileSync(p));
    }
  };
  walk(dir);
  return hash.digest('hex');
}

/** Packages whose installed copy is missing, or whose dist differs from its package's dist (a package with no dist only has to be there). */
function stale(): string[] {
  return packages
    .filter((p) => {
      if (!fs.existsSync(p.copy)) return true;
      const source = digest(path.join(p.source, 'dist'));
      return source !== null && source !== digest(path.join(p.copy, 'dist'));
    })
    .map((p) => p.name);
}

if (process.argv[2] !== 'check') {
  for (const p of packages) fs.rmSync(p.copy, { recursive: true, force: true });
  // The lock file keeps each package's own version and dependencies as they were, and npm goes by it, not by the
  // package's folder. So their entries go too, and npm writes them again; everything else stays locked.
  const lockFile = path.join(root, 'package-lock.json');
  const lock = JSON.parse(fs.readFileSync(lockFile, 'utf8')) as { packages: Record<string, unknown> };
  for (const p of packages) for (const key of Object.keys(lock.packages)) if (key === `node_modules/${p.name}` || key.startsWith(`node_modules/${p.name}/`)) delete lock.packages[key];
  fs.writeFileSync(lockFile, `${JSON.stringify(lock, null, 2)}\n`);
  execSync('npm install', { cwd: root, stdio: 'inherit' });
}
const out = stale();
if (out.length) {
  console.error(`Out of date: ${out.join(', ')}. Build them, then run: npm run refresh-packages`);
  process.exit(1);
}
console.log(`Up to date: ${packages.map((p) => p.name).join(', ')}`);
