// Runs the real engine on scripted changes and writes the reports that ship with the app.
// usage: node scripts/record-reports.mjs [change id ...]
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { analyzeChange, compactReport } from '../packages/runner/src/index.ts';
import { buildDemoRepo } from './demo-repo.mjs';

const read = (path) => JSON.parse(readFileSync(path, 'utf8'));
const changes = [...read('fixtures/demo-changes.json'), ...read('fixtures/landing-changes.json')];
const wanted = process.argv.slice(2);
const repo = '.butterfly/record-repo';
buildDemoRepo(repo, changes);
mkdirSync('fixtures/recorded', { recursive: true });
let failed = 0;
for (const change of changes) {
  if (wanted.length > 0 && !wanted.includes(change.id)) continue;
  const report = await analyzeChange({ repo, base: 'main', head: change.id });
  const proven = report.nodes.filter((node) => node.label === 'PROVEN').length;
  console.log(change.id, report.sandbox.status, `${proven} proven`, JSON.stringify(report.timings));
  if (report.sandbox.status !== 'used') failed++;
  writeFileSync(`fixtures/recorded/${change.id}.json`, JSON.stringify(compactReport(report)) + '\n');
}
process.exit(failed ? 1 : 0);
