// Builds ground truth: runs the probe in the old shop and in every changed shop, then compares.
// usage: node packages/evaluation/oracle/run.mjs <dev|heldout>   (needs DATABASE_URL with the schema applied)
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { applyEdits } from '../../../scripts/demo-repo.mjs';

const set = process.argv[2];
const cases = JSON.parse(readFileSync(`packages/evaluation/cases/${set}.json`, 'utf8'));
const work = mkdtempSync(join(tmpdir(), 'bf-oracle-'));

function probe(name, edits) {
  const dir = join(work, name);
  mkdirSync(dir);
  for (const part of ['src', 'prisma', 'package.json', 'prisma.config.ts']) cpSync(join('demo-shop', part), join(dir, part), { recursive: true });
  symlinkSync(resolve('demo-shop/node_modules'), join(dir, 'node_modules'), 'junction');
  for (const [file, text] of applyEdits((path) => readFileSync(join(dir, path), 'utf8'), edits)) writeFileSync(join(dir, file), text);
  cpSync('packages/evaluation/oracle/probe.mjs', join(dir, '.probe.mjs'));
  const out = join(dir, 'out.json');
  execFileSync(process.execPath, ['--no-warnings', '.probe.mjs', out], { cwd: dir, stdio: 'inherit' });
  return JSON.parse(readFileSync(out, 'utf8'));
}

const old = probe('old', []);
const again = probe('old-again', []);
const unstable = Object.keys(old).filter((key) => old[key].hash !== again[key]?.hash);
if (unstable.length > 0) throw new Error(`The judge disagrees with itself on ${unstable.join(', ')}`);
const truth = {};
for (const item of cases) {
  const next = probe(item.id, item.edits);
  truth[item.id] = Object.keys({ ...old, ...next }).filter((key) => old[key]?.hash !== next[key]?.hash).sort();
  console.log(item.id, item.label, truth[item.id].length);
}
mkdirSync('packages/evaluation/raw', { recursive: true });
writeFileSync(`packages/evaluation/raw/truth-${set}.json`, JSON.stringify({ universe: Object.keys(old).sort(), truth }, null, 1) + '\n');
rmSync(work, { recursive: true, force: true });
