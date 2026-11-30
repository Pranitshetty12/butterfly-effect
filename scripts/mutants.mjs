// Breaks one critical rule at a time and checks that the tests notice.
// usage: node scripts/mutants.mjs <name>   Restores the file afterwards.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const MUTANTS = {
  'skip-controls': {
    file: 'packages/runner/src/functions.ts',
    edits: [
      ['if (!controls.old.agreed) return', 'if (false) return'],
      ['if (!controls.new.agreed) return', 'if (false) return'],
    ],
    tests: ['--project', 'unit', 'packages/runner/test/labels'],
  },
  'dirty-database': {
    file: 'packages/runner/src/scenarios.ts',
    edits: [['const names = chunk.map(() => `${side}_${++this.#counter}`);', 'const names = chunk.map(() => `${side}_shared`);']],
    tests: ['--project', 'unit', 'packages/runner/test/labels'],
  },
  'unknown-is-safe': {
    file: 'packages/analyzer/src/impact.ts',
    edits: [["reach: 'unknown', distance: null", "reach: 'none', distance: null"]],
    tests: ['--project', 'unit', 'packages/analyzer/test/impact'],
  },
  'drop-dynamic-edges': {
    file: 'packages/analyzer/src/graph.ts',
    edits: [["addEdge(target.id, owner, 'dispatches'", "if (false) addEdge(target.id, owner, 'dispatches'"]],
    tests: ['--project', 'unit', 'packages/analyzer/test/graph'],
  },
  'skip-cleanup': {
    file: 'packages/runner/src/sandbox.ts',
    edits: [['    await removeRun(this.run);\n    live.delete(this.run);', '    live.delete(this.run);']],
    tests: ['--project', 'container', 'packages/runner/test/sandbox', '-t', 'cleanup'],
  },
};

const names = process.argv[2] ? [process.argv[2]] : Object.keys(MUTANTS);
let survived = 0;
for (const name of names) {
  const mutant = MUTANTS[name];
  const original = readFileSync(mutant.file, 'utf8');
  let broken = original;
  for (const [find, replace] of mutant.edits) {
    if (broken.split(find).length !== 2) throw new Error(`${name}: expected one match for ${find}`);
    broken = broken.replace(find, () => replace);
  }
  const run = () => spawnSync(process.execPath, ['node_modules/vitest/vitest.mjs', 'run', ...mutant.tests], { encoding: 'utf8' });
  try {
    writeFileSync(mutant.file, broken);
    const result = run();
    const caught = result.status !== 0 && /\d+ failed/.test(result.stdout);
    if (!caught) survived++;
    console.log(`${name}: ${caught ? 'caught' : 'SURVIVED'} (${/Tests\s+(.*)/.exec(result.stdout.replace(/\u001b\[\d+m/g, ''))?.[1] ?? 'no result'})`);
  } finally {
    writeFileSync(mutant.file, original);
  }
  const after = run();
  console.log(`${name}: restored, tests ${after.status === 0 ? 'pass' : 'FAIL'}`);
  if (after.status !== 0) survived++;
}
process.exit(survived ? 1 : 0);
