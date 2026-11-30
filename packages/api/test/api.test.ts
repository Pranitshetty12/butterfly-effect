import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Report } from '@butterfly/runner';
import { buildApi } from '../src/app.ts';
import { Runs } from '../src/runs.ts';
import { Store } from '../src/store.ts';

const report = {
  project: 'P', base: { rev: 'a', commit: '1' }, head: { rev: 'b', commit: '2' }, createdAt: '2026-01-01', nodes: [{ label: 'PROVEN', layer: 'code' }],
  changes: [{ name: 'K', kind: 'modified', typeOnly: false, literals: [{ before: '0.5', after: '0.49' }] }], proofs: [{ id: 'p1' }],
} as unknown as Report;
const HOST = { host: 'localhost:4400' };
const WRITE = { ...HOST, 'x-butterfly': '1' };
let app: FastifyInstance;
let store: Store;
let docker = true;

beforeEach(async () => {
  docker = true;
  store = new Store(':memory:');
  store.save('r1', report, { title: 'T', story: 'S', origin: 'recorded' });
  const runs = new Runs((id, done) => store.save(`${id}-live`, done, { title: id, story: '', origin: 'live' }).id, async (request) => {
    request.onProgress?.('static', 'Comparing');
    return report;
  });
  app = await buildApi({ store, runs, demoRepo: 'x', changes: [{ id: 'c1', title: 'C', story: '' }], evaluationFile: 'nope.json', landingFile: 'nope.json', webRoot: null, docker: async () => docker });
});
afterEach(async () => {
  await app.close();
  store.close();
});

describe('reports', () => {
  test('are listed with a headline and counts', async () => {
    const { reports } = (await app.inject({ url: '/api/reports', headers: HOST })).json();
    expect(reports[0]).toMatchObject({ id: 'r1', headline: 'K: 0.5 became 0.49', counts: { PROVEN: 1 } });
  });
  test('missing ones are a clear 404', async () => {
    expect((await app.inject({ url: '/api/reports/none', headers: HOST })).statusCode).toBe(404);
    expect((await app.inject({ url: '/api/evaluation', headers: HOST })).json().message).toBe('Not measured yet.');
  });
});

describe('verdicts', () => {
  const put = (payload: object, headers: Record<string, string> = WRITE) => app.inject({ method: 'PUT', url: '/api/reports/r1/verdict', payload, headers });
  test('can be set, changed and cleared', async () => {
    expect((await put({ proof: 'p1', verdict: 'expected' })).statusCode).toBe(200);
    expect(store.get('r1')!.verdicts).toEqual({ p1: 'expected' });
    await put({ proof: 'p1', verdict: null });
    expect(store.get('r1')!.verdicts).toEqual({});
  });
  test('refuse bad input', async () => {
    expect((await put({ proof: 'p1', verdict: 'safe' })).statusCode).toBe(400);
    expect((await put({ proof: 'nope', verdict: 'expected' })).statusCode).toBe(404);
  });
  test('refuse other sites', async () => {
    expect((await put({ proof: 'p1', verdict: 'expected' }, { ...WRITE, origin: 'https://evil.test' })).statusCode).toBe(403);
    expect((await put({ proof: 'p1', verdict: 'expected' }, HOST)).statusCode).toBe(403);
    expect((await app.inject({ url: '/api/reports', headers: { host: 'evil.test' } })).statusCode).toBe(421);
  });
});

describe('runs', () => {
  const start = (change: unknown) => app.inject({ method: 'POST', url: '/api/runs', payload: { change }, headers: WRITE });
  test('stream progress and end with a report', async () => {
    const { id } = (await start('c1')).json();
    const events = await app.inject({ url: `/api/runs/${id}/events`, headers: HOST });
    expect(events.body).toContain('Comparing');
    expect(events.body).toContain('c1-live');
  });
  test('only accept listed changes', async () => {
    for (const change of ['../x', '--help', 'main', 5, null]) expect((await start(change)).statusCode).toBe(400);
  });
  test('explain when Docker is missing', async () => {
    docker = false;
    expect((await start('c1')).json().message).toContain('Docker is not running');
  });
});

test('every response carries the security headers', async () => {
  const { headers } = await app.inject({ url: '/api/reports', headers: HOST });
  expect(headers['content-security-policy']).toContain("script-src 'self'");
  expect(headers['x-content-type-options']).toBe('nosniff');
});
