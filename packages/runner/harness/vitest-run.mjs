// Runs the project's own Vitest suite and prints results behind a nonce.
// It is copied into the project first so that `vitest` resolves to the project's version.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startVitest } from 'vitest/node';

const nonce = readFileSync(0, 'utf8').trim();
const coverage = process.argv[2] === 'coverage';
const file = join(tmpdir(), 'bf-coverage.jsonl');
process.env.BF_COVERAGE_FILE = file;
writeFileSync(file, '');
const write = process.stdout.write.bind(process.stdout);
process.stdout.write = () => true;
const vitest = await startVitest(
  'test',
  [],
  {
    root: process.cwd(),
    run: true,
    watch: false,
    cache: false,
    reporters: [{}],
    maxWorkers: 1,
    ...(coverage ? { setupFiles: [fileURLToPath(new URL('./vitest-setup.mjs', import.meta.url))] } : {}),
  },
  { cacheDir: join(tmpdir(), 'bf-vite') },
);
const results = [];
for (const module of vitest?.state.getTestModules() ?? []) {
  for (const test of module.children.allTests()) {
    results.push({ file: module.moduleId, test: test.fullName, state: test.result().state });
  }
}
await vitest?.close();
const lines = existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean) : [];
write(`${nonce} ${JSON.stringify({ results, coverage: lines.map((line) => JSON.parse(line)) })}\n`, () => process.exit(0));
