// Runs project code. Anything here can be interfered with by that code, so the
// supervisor owns timeouts and the host never trusts this process with anything else.
import { Session } from 'node:inspector';
import { pathToFileURL } from 'node:url';
import { decode, encode } from './codec.mjs';
import { reseed, setClock } from './control.mjs';

const send = process.send.bind(process);
const ROOT = '/work/';
const load = (module) => import(pathToFileURL(ROOT + module).href);

function failure(error) {
  return { status: 'threw', value: encode(error instanceof Error ? error : { thrown: error }) };
}

async function callOne(fn, wire) {
  reseed();
  let args;
  try {
    args = decode(wire);
    const before = JSON.stringify(wire);
    const value = encode(await fn(...args));
    const after = encode(args);
    const mutated = JSON.stringify(after) !== before;
    return { status: 'value', value: mutated ? { $: 'with-arguments', v: value, args: after } : value };
  } catch (error) {
    return failure(error);
  }
}

let session = null;
function post(method, params) {
  let out;
  session.post(method, params, (error, result) => {
    if (error) throw error;
    out = result;
  });
  return out;
}
function startCoverage() {
  if (!session) {
    session = new Session();
    session.connect();
    post('Profiler.enable');
  }
  post('Profiler.startPreciseCoverage', { callCount: true, detailed: false });
}
function takeCoverage() {
  const hits = [];
  for (const script of post('Profiler.takePreciseCoverage').result) {
    if (!script.url.startsWith(`file://${ROOT}`) || script.url.includes('/node_modules/')) continue;
    const file = decodeURIComponent(script.url.slice(`file://${ROOT}`.length));
    for (const fn of script.functions) {
      const range = fn.ranges[0];
      if (range.count > 0 && fn.functionName !== '') hits.push([file, range.startOffset, range.endOffset]);
      else if (range.count > 0 && range.startOffset > 0) hits.push([file, range.startOffset, range.endOffset]);
    }
  }
  return hits;
}

function parseBody(response) {
  const type = String(response.headers['content-type'] ?? '');
  if (response.payload === '') return null;
  if (type.includes('json')) {
    try {
      return JSON.parse(response.payload);
    } catch {
      return response.payload;
    }
  }
  return response.payload;
}

async function scenarioOne(item) {
  reseed();
  setClock(item.clock);
  process.env.DATABASE_URL = item.database;
  const results = [];
  const coverage = [];
  let app;
  try {
    const module = await load(item.module);
    app = await module[item.export]();
    if (typeof app?.inject !== 'function') throw new Error(`${item.export} did not return a Fastify app`);
    await app.ready();
    if (item.coverage) startCoverage();
    for (const step of item.steps) {
      if (item.coverage) takeCoverage();
      try {
        const response = await app.inject({
          method: step.method,
          url: step.url,
          ...(step.body === undefined ? {} : { payload: step.body, headers: { 'content-type': 'application/json' } }),
        });
        results.push({ status: response.statusCode, body: encode(parseBody(response)), error: null });
      } catch (error) {
        results.push({ status: 0, body: null, error: String(error?.message ?? error) });
      }
      if (item.coverage) coverage.push(takeCoverage());
    }
    return { ok: true, results, coverage };
  } catch (error) {
    return { ok: false, error: String(error?.stack ?? error).slice(0, 2000), results, coverage };
  } finally {
    try {
      await app?.close();
    } catch {
      // Closing is best effort. The process is disposable.
    }
  }
}

process.on('message', async (job) => {
  try {
    if (job.op === 'calls') {
      const module = await load(job.module);
      const fn = module[job.export];
      if (typeof fn !== 'function') return send({ fatal: `${job.export} is not an exported function` });
      for (let i = 0; i < job.items.length; i++) send({ index: i, result: await callOne(fn, job.items[i]) });
    } else if (job.op === 'scenarios') {
      for (let i = 0; i < job.items.length; i++) send({ index: i, result: await scenarioOne(job.items[i]) });
    }
    send({ done: true });
  } catch (error) {
    send({ fatal: String(error?.stack ?? error).slice(0, 2000) });
  }
});
process.on('uncaughtException', (error) => send({ fatal: `uncaught: ${String(error?.stack ?? error).slice(0, 2000)}` }));
process.on('unhandledRejection', (error) => send({ fatal: `unhandled rejection: ${String(error?.stack ?? error).slice(0, 2000)}` }));
send({ ready: true });
