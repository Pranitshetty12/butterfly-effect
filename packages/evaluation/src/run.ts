// Runs the engine on the cases of one shard and keeps a small raw record of each.
// usage: node packages/evaluation/src/run.ts <dev|heldout> <shard> <shards>
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { compareRevisions } from '@butterfly/analyzer';
import { analyzeChange } from '@butterfly/runner';
import { buildDemoRepo } from '../../../scripts/demo-repo.mjs';
import { fileImports, fullStatic, symbolsOnly } from './baselines.ts';

interface Case {
  id: string;
  title: string;
  edits: { file: string; find: string; replace: string }[];
}

const [set, shard = '0', shards = '1'] = process.argv.slice(2);
const cases = (JSON.parse(readFileSync(`packages/evaluation/cases/${set}.json`, 'utf8')) as Case[]).filter((_, i) => i % Number(shards) === Number(shard));
const repo = `.butterfly/eval-${set}`;
buildDemoRepo(repo, cases);
mkdirSync(`packages/evaluation/raw/${set}`, { recursive: true });
for (const item of cases) {
  const started = performance.now();
  const comparison = await compareRevisions(repo, 'main', item.id);
  const report = await analyzeChange({ repo, base: 'main', head: item.id });
  const record = {
    id: item.id,
    sandbox: report.sandbox,
    runtime: report.runtime,
    seconds: Math.round((performance.now() - started) / 100) / 10,
    timings: report.timings,
    changes: report.changes.map(({ id, kind, typeOnly }) => ({ id, kind, typeOnly })),
    predicted: {
      fileImports: fileImports(comparison),
      symbolsOnly: symbolsOnly(comparison),
      static: fullStatic(comparison),
      staticRuntime: report.nodes.filter((node) => node.label !== 'NO KNOWN PATH').map((node) => node.id),
    },
    labels: Object.fromEntries(report.nodes.filter((node) => node.layer !== 'test').map((node) => [node.id, node.label])),
    proofs: report.proofs.map(({ target, label, reason, inputsTried, reproduction, example }) => ({
      target, label, reason, inputsTried, reproduced: reproduction?.differed ?? null,
      example: example?.kind === 'function' ? { args: example.args, text: example.argsText } : example ? { steps: example.scenario.steps, clock: example.scenario.clock, step: example.step } : null,
    })),
    selected: report.tests.map((test) => test.id),
    testCount: report.testCount,
    suite: report.suite,
  };
  writeFileSync(`packages/evaluation/raw/${set}/${item.id}.json`, JSON.stringify(record, null, 1) + '\n');
  console.log(item.id, report.sandbox.status, `${record.proofs.filter((proof) => proof.label === 'PROVEN').length} proven`, `${record.seconds}s`);
}
