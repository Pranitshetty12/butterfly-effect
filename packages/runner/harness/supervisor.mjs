// Speaks JSON lines with the host and owns the worker process: it starts it,
// times it out, and replaces it whenever a fresh process is asked for.
import { fork } from 'node:child_process';
import { createInterface } from 'node:readline';

let nonce = null;
let worker = null;
let handler = null;

function stop() {
  if (worker) {
    worker.removeAllListeners();
    worker.kill('SIGKILL');
    worker = null;
  }
}

function start() {
  return new Promise((resolve, reject) => {
    worker = fork(new URL('./worker.mjs', import.meta.url), [], {
      cwd: '/work',
      execArgv: ['--no-warnings', '--import', '/bf/control.mjs', '--import', '/bf/hooks.mjs'],
      stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
      env: { PATH: process.env.PATH, HOME: '/tmp', TZ: 'UTC', LANG: 'C.UTF-8', NODE_ENV: 'test' },
    });
    let stderr = '';
    worker.stderr.on('data', (chunk) => {
      if (stderr.length < 2000) stderr += chunk;
    });
    const timer = setTimeout(() => reject(new Error(`worker did not start in time. ${stderr}`)), 20_000);
    worker.on('message', (message) => {
      if (message?.ready) {
        clearTimeout(timer);
        resolve();
      } else handler?.(message);
    });
    worker.on('exit', () => {
      clearTimeout(timer);
      reject(new Error(`worker did not start. ${stderr}`));
      handler?.({ exit: true });
    });
  });
}

async function run(job) {
  const out = new Array(job.items.length).fill(null);
  let offset = 0;
  while (offset < job.items.length) {
    if (job.fresh || !worker) {
      stop();
      await start();
    }
    const slice = job.perItem ? job.items.slice(offset, offset + 1) : job.items.slice(offset);
    const outcome = await new Promise((resolve) => {
      let reached = 0;
      let timer;
      const arm = () => {
        clearTimeout(timer);
        timer = setTimeout(() => resolve({ reached, timeout: true }), job.timeoutMs);
      };
      arm();
      handler = (message) => {
        if (message.done) resolve({ reached: slice.length });
        else if (message.fatal) resolve({ reached, fatal: message.fatal });
        else if (message.exit) resolve({ reached, fatal: 'the process exited' });
        else if (Number.isInteger(message.index) && message.index === reached) {
          out[offset + reached] = message.result;
          reached++;
          arm();
        }
      };
      worker.send({ op: job.op, module: job.module, export: job.export, items: slice });
      // `resolve` is called once; later calls are ignored by the promise.
    });
    handler = null;
    offset += outcome.reached;
    if (outcome.timeout) {
      out[offset++] = { timeout: true };
      stop();
    } else if (outcome.fatal) {
      out[offset++] = { fatal: outcome.fatal };
      stop();
    }
  }
  if (job.fresh) stop();
  return out;
}

const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
for await (const line of lines) {
  const message = JSON.parse(line);
  if (nonce === null) {
    nonce = message.nonce;
    process.stdout.write(`${nonce} {"ready":true}\n`);
    continue;
  }
  let reply;
  try {
    reply = { id: message.id, items: await run(message) };
  } catch (error) {
    reply = { id: message.id, error: String(error?.message ?? error) };
  }
  process.stdout.write(`${nonce} ${JSON.stringify(reply)}\n`);
}
stop();
process.exit(0);
