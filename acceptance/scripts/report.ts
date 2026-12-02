// Turns a cucumber JSON report into per-area totals and the full list of
// failures, pending and skipped scenarios with their reasons.
// Usage: node scripts/report.ts [reports/all.json] [reports/failures.md]
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const input = path.resolve(process.argv[2] ?? 'reports/all.json');
const output = path.resolve(process.argv[3] ?? input.replace(/\.json$/, '-failures.md'));

interface Step {
  keyword: string;
  name: string;
  hidden?: boolean;
  result: { status: string; error_message?: string };
  embeddings?: { data: string; mime_type: string }[];
}
interface Element {
  name: string;
  line: number;
  type: string;
  steps: Step[];
}
interface Feature {
  uri: string;
  name: string;
  elements: Element[];
}

const features = JSON.parse(readFileSync(input, 'utf8')) as Feature[];
const order = ['failed', 'undefined', 'pending', 'skipped', 'passed'];
type Row = { area: string; file: string; feature: string; scenario: string; line: number; status: string; steps: Step[] };
const rows: Row[] = [];

for (const f of features) {
  const uri = f.uri.replace(/\\/g, '/');
  const area = path.posix.basename(path.posix.dirname(uri));
  for (const el of f.elements.filter((e) => e.type === 'scenario')) {
    const statuses = el.steps.map((s) => s.result.status);
    const status = order.find((o) => statuses.includes(o)) ?? 'passed';
    rows.push({ area, file: `${area}/${path.posix.basename(uri)}`, feature: f.name, scenario: el.name, line: el.line, status, steps: el.steps });
  }
}

const text = (e: { data: string }) => Buffer.from(e.data, 'base64').toString('utf8');
const areas = [...new Set(rows.map((r) => r.area))].sort();
const out: string[] = ['# Acceptance run', '', `From \`${path.basename(input)}\`.`, '', '| Area | Passed | Failed | Skipped | Pending | Undefined |', '| --- | ---: | ---: | ---: | ---: | ---: |'];
for (const a of [...areas, 'TOTAL']) {
  const mine = rows.filter((r) => a === 'TOTAL' || r.area === a);
  const n = (s: string) => mine.filter((r) => r.status === s).length;
  out.push(`| ${a} | ${n('passed')} | ${n('failed')} | ${n('skipped')} | ${n('pending')} | ${n('undefined')} |`);
}

for (const status of ['failed', 'pending', 'undefined', 'skipped']) {
  const mine = rows.filter((r) => r.status === status);
  out.push('', `## ${status} (${mine.length})`, '');
  for (const r of mine) {
    const visible = r.steps.filter((s) => !s.hidden);
    const bad = visible.find((s) => s.result.status === status) ?? r.steps.find((s) => s.result.status === status);
    out.push(`- ${r.file}:${r.line} — ${r.scenario}`);
    if (status === 'failed') {
      out.push(`  - step: \`${bad?.keyword ?? ''}${bad?.name ?? '(hook)'}\``);
      out.push('    ```', ...(bad?.result.error_message ?? '').split('\n').filter((l) => !/^\s+at /.test(l)).map((l) => `    ${l}`), '    ```');
    } else {
      if (status !== 'skipped') out.push(`  - step: \`${bad?.keyword ?? ''}${bad?.name ?? '(hook)'}\``);
      const notes = r.steps.flatMap((s) => (s.embeddings ?? []).map(text)).filter((t) => /^(Skipped|Pending)/.test(t));
      for (const n of [...new Set(notes)]) out.push(`  - ${n}`);
    }
  }
}

writeFileSync(output, out.join('\n') + '\n');
console.log(out.slice(0, 6 + areas.length + 1).join('\n'));
console.log(`\nWritten to ${output}`);
