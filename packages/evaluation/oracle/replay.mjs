// Checks proofs the judge did not also see, by running the engine's own example
// in plain Node, outside the engine and its sandbox. Functions need nothing else;
// routes need DATABASE_URL with the schema applied.
// usage: node packages/evaluation/oracle/replay.mjs <dev|heldout>
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { applyEdits } from '../../../scripts/demo-repo.mjs';

const set = process.argv[2];
const cases = JSON.parse(readFileSync(`packages/evaluation/cases/${set}.json`, 'utf8'));
const { truth, universe } = JSON.parse(readFileSync(`packages/evaluation/raw/truth-${set}.json`, 'utf8'));
const work = mkdtempSync(join(tmpdir(), 'bf-replay-'));

function copy(name, edits) {
  const dir = join(work, name);
  mkdirSync(dir);
  for (const part of ['src', 'prisma', 'package.json', 'prisma.config.ts']) cpSync(join('demo-shop', part), join(dir, part), { recursive: true });
  symlinkSync(resolve('demo-shop/node_modules'), join(dir, 'node_modules'), 'junction');
  for (const [file, text] of applyEdits((path) => readFileSync(join(dir, path), 'utf8'), edits)) writeFileSync(join(dir, file), text);
  return dir;
}

const ROUTE = `import { readFileSync } from 'node:fs';
import pg from 'pg';
const RealDate = Date;
const { steps, clock, url } = JSON.parse(readFileSync(0, 'utf8'));
globalThis.Date = new Proxy(RealDate, { construct: (t, a, n) => Reflect.construct(t, a.length ? a : [RealDate.parse(clock)], n), get: (t, k) => (k === 'now' ? () => RealDate.parse(clock) : Reflect.get(t, k)) });
const { buildApp } = await import('./src/server/app.ts');
const client = new pg.Client({ connectionString: url });
await client.connect();
const tables = (await client.query("SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY 1")).rows.map((row) => row.tablename);
await client.query('TRUNCATE ' + tables.map((name) => '"' + name + '"').join(', ') + ' RESTART IDENTITY CASCADE');
await client.query(readFileSync('prisma/seed.sql', 'utf8'));
const app = await buildApp(url);
const out = [];
for (const step of steps) {
  const response = await app.inject({ method: step.method, url: step.url, ...(step.body === undefined ? {} : { payload: step.body }) });
  out.push([response.statusCode, response.payload]);
}
await app.close();
const rows = {};
for (const table of tables) rows[table] = (await client.query('SELECT to_jsonb(x)::text AS t FROM "' + table + '" x ORDER BY 1')).rows.map((row) => row.t);
await client.end();
console.log(JSON.stringify({ out, rows }));
process.exit(0);
`;

const old = copy('old', []);
const run = (dir, proof) => {
  if (proof.example.text) {
    const file = proof.target.split('#')[0];
    const name = proof.target.split('#')[1];
    const code = `import { ${name} } from './${file}';
let out; try { out = ['value', await ${proof.example.text}]; } catch (e) { out = ['threw', String(e)]; }
console.log(JSON.stringify(out));`;
    writeFileSync(join(dir, '.replay.mjs'), code);
    return execFileSync(process.execPath, ['--no-warnings', '.replay.mjs'], { cwd: dir, encoding: 'utf8' });
  }
  writeFileSync(join(dir, '.replay.mjs'), ROUTE);
  return execFileSync(process.execPath, ['--no-warnings', '.replay.mjs'], { cwd: dir, encoding: 'utf8', input: JSON.stringify({ steps: proof.example.steps, clock: proof.example.clock, url: process.env.DATABASE_URL }) });
};

const results = [];
for (const name of readdirSync(`packages/evaluation/raw/${set}`).sort()) {
  const record = JSON.parse(readFileSync(`packages/evaluation/raw/${set}/${name}`, 'utf8'));
  const seen = new Set(truth[record.id]);
  const open = record.proofs.filter((proof) => proof.label === 'PROVEN' && universe.includes(proof.target) && !seen.has(proof.target));
  if (open.length === 0) continue;
  const next = copy(record.id, cases.find((item) => item.id === record.id).edits);
  for (const proof of open) {
    const needsDatabase = !proof.example.text;
    if (needsDatabase && !process.env.DATABASE_URL) {
      results.push({ case: record.id, target: proof.target, verdict: 'not replayed', example: JSON.stringify(proof.example.steps) });
      continue;
    }
    const a = run(old, proof);
    const b = run(next, proof);
    results.push({ case: record.id, target: proof.target, verdict: a !== b ? 'real difference' : 'NO DIFFERENCE', example: proof.example.text ?? JSON.stringify(proof.example.steps), old: a.trim().slice(0, 200), new: b.trim().slice(0, 200) });
  }
}
rmSync(work, { recursive: true, force: true });
writeFileSync(`packages/evaluation/raw/replay-${set}.json`, JSON.stringify(results, null, 1) + '\n');
for (const item of results) console.log(item.case, item.target, item.verdict, item.example.slice(0, 120));
