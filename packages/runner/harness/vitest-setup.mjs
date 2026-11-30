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

const paths = new Set();
function take() {
  const hits = new Set();
  for (const script of post('Profiler.takePreciseCoverage').result) {
    const path = script.url.replace(/^file:\/\//, '').split('?')[0];
    if (!path.startsWith('/work/') || path.includes('/node_modules/')) continue;
    paths.add(path);
    for (const fn of script.functions) if (fn.functionName && fn.ranges[0].count > 0) hits.add(`${decodeURIComponent(path.slice(6))}#${fn.functionName}`);
  }
  return [...hits];
}

beforeEach(() => {
  take();
});
afterEach(() => {
  const state = expect.getState();
  appendFileSync('/tmp/bf-coverage.jsonl', JSON.stringify({ file: state.testPath, test: state.currentTestName, hits: take() }) + '\n');
});
