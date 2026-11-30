import { existsSync, readFileSync } from 'node:fs';
import fastifyStatic from '@fastify/static';
import Fastify from 'fastify';
import type { FastifyInstance } from 'fastify';
import { dockerAvailable } from '@butterfly/runner';
import type { Runs } from './runs.ts';
import type { Store, Verdict } from './store.ts';

export interface DemoChange {
  id: string;
  title: string;
  story: string;
}

export interface AppOptions {
  store: Store;
  runs: Runs;
  demoRepo: string;
  changes: DemoChange[];
  evaluationFile: string;
  landingFile: string;
  webRoot: string | null;
  docker?: () => Promise<boolean>;
}

const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'";
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

export async function buildApi(options: AppOptions): Promise<FastifyInstance> {
  const app = Fastify({ bodyLimit: 64_000 });
  const docker = options.docker ?? dockerAvailable;

  app.addHook('onRequest', async (request, reply) => {
    // A local tool must not be reachable through another site's DNS or forms.
    if (!LOCAL.test(request.headers.host ?? '')) return reply.status(421).send({ message: 'This server only answers on localhost.' });
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      const origin = request.headers.origin;
      if (origin !== undefined && origin !== `http://${request.headers.host}`) return reply.status(403).send({ message: 'Requests from other sites are refused.' });
      if (request.headers['x-butterfly'] !== '1') return reply.status(403).send({ message: 'The x-butterfly header is required.' });
    }
    return undefined;
  });
  app.addHook('onSend', async (_request, reply) => {
    reply.header('content-security-policy', CSP);
    reply.header('x-content-type-options', 'nosniff');
    reply.header('referrer-policy', 'no-referrer');
    reply.header('cross-origin-resource-policy', 'same-origin');
  });

  app.get('/api/reports', async () => ({ reports: options.store.list() }));

  app.get<{ Params: { id: string } }>('/api/reports/:id', async (request, reply) => {
    const found = options.store.get(request.params.id);
    return found ?? reply.status(404).send({ message: 'There is no report with this id.' });
  });

  app.put<{ Params: { id: string }; Body: { proof?: unknown; verdict?: unknown } }>('/api/reports/:id/verdict', async (request, reply) => {
    const { proof, verdict } = request.body ?? {};
    if (typeof proof !== 'string' || ![null, 'expected', 'unexpected'].includes(verdict as string | null)) return reply.status(400).send({ message: 'A proof id and a verdict are required.' });
    const found = options.store.get(request.params.id);
    if (!found?.report.proofs.some((item) => item.id === proof)) return reply.status(404).send({ message: 'There is no such proof.' });
    options.store.judge(request.params.id, proof, verdict as Verdict | null);
    return { ok: true };
  });

  app.get('/api/changes', async () => ({ changes: options.changes, docker: await docker() }));

  app.post<{ Body: { change?: unknown } }>('/api/runs', async (request, reply) => {
    const change = options.changes.find((item) => item.id === request.body?.change);
    if (!change) return reply.status(400).send({ message: 'Choose one of the listed changes.' });
    if (!(await docker())) return reply.status(409).send({ message: 'Docker is not running, so nothing can be executed. Recorded results still work.' });
    const run = options.runs.start(change.id, options.demoRepo);
    if (!run) return reply.status(409).send({ message: 'Another analysis is already running.' });
    return reply.status(202).send({ id: run.id });
  });

  app.get<{ Params: { id: string } }>('/api/runs/:id/events', (request, reply) => {
    const run = options.runs.get(request.params.id);
    if (!run) {
      void reply.status(404).send({ message: 'There is no such run.' });
      return;
    }
    reply.hijack();
    reply.raw.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
    let sent = 0;
    const push = (current: typeof run): void => {
      for (; sent < current.events.length; sent++) reply.raw.write(`event: progress\ndata: ${JSON.stringify(current.events[sent])}\n\n`);
      if (current.state !== 'running') {
        reply.raw.write(`event: ${current.state}\ndata: ${JSON.stringify({ report: current.report, error: current.error })}\n\n`);
        stop();
        reply.raw.end();
      }
    };
    const stop = options.runs.watch(run.id, push);
    request.raw.on('close', stop);
    push(run);
  });

  const file = (path: string, missing: string) => async (_request: unknown, reply: { status: (code: number) => { send: (body: unknown) => unknown } }) =>
    existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : reply.status(404).send({ message: missing });
  app.get('/api/landing', file(options.landingFile, 'The recorded sample is missing.'));
  app.get('/api/evaluation', file(options.evaluationFile, 'Not measured yet.'));

  if (options.webRoot) {
    await app.register(fastifyStatic, { root: options.webRoot, index: 'index.html' });
    app.setNotFoundHandler((request, reply) => {
      if (request.url.startsWith('/api/')) return reply.status(404).send({ message: 'Not found.' });
      return reply.sendFile('index.html');
    });
  }
  return app;
}
