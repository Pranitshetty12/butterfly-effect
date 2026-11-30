// Runs the project's own Vitest suite and prints results behind a nonce.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const nonce = readFileSync(0, 'utf8').trim();
const coverage = process.argv[2] === 'coverage';
mkdirSync('/work/.bf', { recursive: true });
copyFileSync('/bf/vitest-setup.mjs', '/work/.bf/setup.mjs');
writeFileSync('/tmp/bf-coverage.jsonl', '');
const require = createRequire('/work/package.json');
const { startVitest } = await import(pathToFileURL(require.resolve('vitest/node')).href);
const write = process.stdout.write.bind(process.stdout);
process.stdout.write = () => true;
const vitest = await startVitest(
  'test',
  [],
  {
    root: '/work',
    run: true,
    watch: false,
    cache: false,
    reporters: [{}],
    maxWorkers: 1,
    ...(coverage ? { setupFiles: ['/work/.bf/setup.mjs'] } : {}),
  },
  { cacheDir: '/tmp/vite' },
);
const results = [];
for (const module of vitest?.state.getTestModules() ?? []) {
  for (const test of module.children.allTests()) {
    results.push({ file: module.moduleId, test: test.fullName, state: test.result().state });
  }
}
await vitest?.close();
const lines = existsSync('/tmp/bf-coverage.jsonl') ? readFileSync('/tmp/bf-coverage.jsonl', 'utf8').split('\n').filter(Boolean) : [];
write(`${nonce} ${JSON.stringify({ results, coverage: lines.map((line) => JSON.parse(line)) })}\n`, () => process.exit(0));
