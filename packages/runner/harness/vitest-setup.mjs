// Copied into the project and loaded by Vitest. Records which project functions each test ran.
import { appendFileSync } from 'node:fs';
import { Session } from 'node:inspector';
import { afterEach, beforeEach, expect } from 'vitest';

const session = new Session();
session.connect();
function post(method, params) {
  let out;
  session.post(method, params, (error, result) => {
    if (error) throw error;
    out = result;
  });
  return out;
}
post('Profiler.enable');
post('Profiler.startPreciseCoverage', { callCount: true, detailed: false });

const root = `${process.cwd().replaceAll('\\', '/')}/`;
const out = process.env.BF_COVERAGE_FILE;
function take() {
  const hits = new Set();
  for (const script of post('Profiler.takePreciseCoverage').result) {
    const path = decodeURIComponent(script.url.replace(/^file:\/\/(\/(?=[A-Za-z]:))?/, '').split('?')[0]);
    if (!path.startsWith(root) || path.includes('/node_modules/')) continue;
    for (const fn of script.functions) if (fn.functionName && fn.ranges[0].count > 0) hits.add(`${path.slice(root.length)}#${fn.functionName}`);
  }
  return [...hits];
}

beforeEach(() => {
  take();
});
afterEach(() => {
  const state = expect.getState();
  appendFileSync(out, JSON.stringify({ file: state.testPath, test: state.currentTestName, hits: take() }) + '\n');
});
