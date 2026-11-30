import { describe, expect, test } from 'vitest';
import { applyProofs } from '../src/engine.ts';
import { controlOf, decideLabel, reproduce } from '../src/functions.ts';
import type { Channels } from '../src/functions.ts';
import { rankTests } from '../src/report.ts';
import type { Control, Proof, Report, ReportNode, Reproduction, Scenario } from '../src/report.ts';
import { ScenarioRunner, blame, cutAfter, differenceOf, proveScenarios } from '../src/scenarios.ts';
import type { Sandbox } from '../src/sandbox.ts';

const yes: Control = { runs: 2, agreed: true, detail: null };
const no: Control = { runs: 2, agreed: false, detail: 'x' };
const repeats = (differed: number, attempts = 5): Reproduction => ({ attempts, differed, runs: [] });

describe('the label rule', () => {
  test.each([
    ['old control fails', { old: no, new: yes }, true, repeats(5), 'UNSTABLE'],
    ['new control fails', { old: yes, new: no }, true, repeats(5), 'UNSTABLE'],
    ['four of five', { old: yes, new: yes }, true, repeats(4), 'UNSTABLE'],
    ['only three attempts', { old: yes, new: yes }, true, repeats(3, 3), 'UNSTABLE'],
    ['never repeated', { old: yes, new: yes }, true, null, 'UNSTABLE'],
    ['nothing found', { old: yes, new: yes }, false, null, 'POSSIBLE'],
    ['five of five', { old: yes, new: yes }, true, repeats(5), 'PROVEN'],
  ] as const)('%s', (_name, controls, found, reproduction, label) => {
    expect(decideLabel(controls, found, reproduction).label).toBe(label);
  });

  test('controls compare every input', () => {
    const a = { status: 'value' as const, value: 1 };
    expect(controlOf([a, a], [a, a]).agreed).toBe(true);
    expect(controlOf([a, a], [a, { ...a, value: 2 }]).agreed).toBe(false);
  });

  test('a repeat only counts when both sides match their first run', async () => {
    let calls = 0;
    const channel = (value: () => unknown) => ({ send: async () => [{ status: 'value', value: value() }] }) as unknown as Channels['old'];
    const target = { file: 'a.ts', exportName: 'f', id: 'x', params: [], interesting: [], words: [] };
    const first = { status: 'value' as const, value: 0 };
    const result = await reproduce({ old: channel(() => 0), new: channel(() => (calls++ === 2 ? 9 : 1)) }, target, [], first, { status: 'value', value: 1 });
    expect(result).toMatchObject({ attempts: 5, differed: 4 });
  });
});

describe('every scenario gets its own clean database', () => {
  function harness(perItem = false) {
    const created: string[] = [];
    const dropped: string[] = [];
    const jobs: { items: { database: string }[]; fresh?: boolean; perItem?: boolean }[] = [];
    const sandbox = {
      createDatabases: async (_side: string, names: string[]) => void created.push(...names),
      dumpAndDrop: async (names: string[]) => {
        dropped.push(...names);
        return new Map(names.map((name) => [name, {}]));
      },
      drop: async (names: string[]) => void dropped.push(...names),
      url: (_side: string, name: string) => `db/${name}`,
    } as unknown as Sandbox;
    const channel = {
      send: async (job: (typeof jobs)[number]) => {
        jobs.push(job);
        return job.items.map(() => ({ ok: true, results: [], coverage: [] }));
      },
    } as unknown as Channels['old'];
    const config = { name: '', sources: [], tests: [], app: { module: 'a', export: 'b', isolation: perItem ? 'process' : 'app' }, prisma: null, recordings: [], features: [] } as const;
    return { created, dropped, jobs, runner: new ScenarioRunner(sandbox, { old: channel, new: channel }, config as never) };
  }
  const scenarios = Array.from({ length: 30 }, (_, i): Scenario => ({ name: `s${i}`, origin: 'recorded', clock: '', steps: [{ method: 'GET', url: '/' }] }));

  test('no database is ever used twice and all are dropped', async () => {
    const { created, dropped, jobs, runner } = harness();
    await runner.run('old', scenarios);
    await runner.run('old', scenarios);
    const used = jobs.flatMap((job) => job.items.map((item) => item.database));
    expect(used).toHaveLength(60);
    expect(new Set(used).size).toBe(60);
    expect(new Set(created)).toEqual(new Set(used.map((url) => url.slice(3))));
    expect(new Set(dropped)).toEqual(new Set(created));
  });

  test('each batch is a new process, or each scenario when asked', async () => {
    const a = harness();
    await a.runner.run('new', scenarios);
    expect(a.jobs.every((job) => job.fresh)).toBe(true);
    const b = harness(true);
    await b.runner.run('new', scenarios.slice(0, 2));
    expect(b.jobs.every((job) => job.perItem)).toBe(true);
  });
});

describe('scenario comparison', () => {
  const seen = (body: unknown, database = {}) => ({ ok: true, error: null, steps: [{ status: 200, body, error: null }], database, coverage: [] });
  test('responses, stored rows and errors all count', () => {
    expect(differenceOf(seen(1), seen(1))).toBeNull();
    expect(differenceOf(seen(1), seen(2))?.steps).toEqual([0]);
    expect(differenceOf(seen(1, { T: [{ id: 1, v: 1 }] }), seen(1, { T: [{ id: 1, v: 2 }] }))?.database).toHaveLength(1);
    expect(differenceOf(seen(1), { ...seen(1), ok: false, error: 'boom' })).not.toBeNull();
  });
  test('blame goes to differing answers and to the first request that stored something different', () => {
    const routes = [{ id: 'A', method: 'POST', path: '/a' }, { id: 'B', method: 'POST', path: '/b' }, { id: 'C', method: 'GET', path: '/c' }];
    const scenario: Scenario = { name: '', origin: 'recorded', clock: '', steps: [{ method: 'POST', url: '/a' }, { method: 'POST', url: '/b' }, { method: 'GET', url: '/c' }] };
    const row = { table: 'T', kind: 'changed' as const, key: '', before: null, after: null, columns: [] };
    expect(blame(routes, scenario, { steps: [2], database: [row] }, 0)).toEqual(['C', 'A']);
    // Without knowing which request stored it, no route is accused.
    expect(blame(routes, scenario, { steps: [], database: [row] })).toEqual([]);
    expect(blame(routes, scenario, { steps: [], database: [] })).toEqual([]);
  });
  test('steps after the difference are cut', () => {
    const scenario: Scenario = { name: '', origin: 'recorded', clock: '', steps: [1, 2, 3].map((n) => ({ method: 'GET', url: `/${n}` })) };
    expect(cutAfter(scenario, 1).steps).toHaveLength(2);
    expect(cutAfter(scenario, undefined)).toBe(scenario);
  });
  test('an app that never runs is a failure, not agreement', async () => {
    const runner = { run: async (_side: string, list: Scenario[]) => list.map(() => ({ ok: false, error: 'cannot start', steps: [], database: {}, coverage: [] })) } as unknown as ScenarioRunner;
    const route = { id: 'route:GET /', method: 'GET', path: '/' };
    const result = await proveScenarios(runner, {} as never, [route], new Set([route.id]), [{ name: '', origin: 'recorded', clock: '', steps: [{ method: 'GET', url: '/' }] }]);
    expect(result.failure).toContain('cannot start');
    expect(result.proofs).toEqual([]);
  });
  test('a route nothing reaches is unknown', async () => {
    const runner = { run: async (_side: string, list: Scenario[]) => list.map(() => ({ ok: true, error: null, steps: [], database: {}, coverage: [] })) } as unknown as ScenarioRunner;
    const routes = [{ id: 'route:GET /a', method: 'GET', path: '/a' }, { id: 'route:GET /b', method: 'GET', path: '/b' }];
    const result = await proveScenarios(runner, {} as never, routes, new Set(routes.map((route) => route.id)), [{ name: '', origin: 'recorded', clock: '', steps: [{ method: 'GET', url: '/a' }] }]);
    expect(result.proofs.find((proof) => proof.target === 'route:GET /b')!.label).toBe('UNKNOWN');
  });
});

describe('reports', () => {
  const node = (id: string, patch: Partial<ReportNode> = {}): ReportNode => ({ id, kind: 'table', layer: 'data', name: id, file: null, line: null, endLine: null, exported: false, side: 'both', label: 'POSSIBLE', reason: '', distance: 1, path: [], source: null, proof: null, executed: false, ...patch });
  test('a proven scenario proves the rows and columns it changed, and nothing else', () => {
    const report = { nodes: [node('route:POST /o', { kind: 'route' }), node('table:Invoice'), node('column:Invoice.tax'), node('column:Invoice.number'), node('table:Stock')], proofs: [] as Proof[] } as unknown as Report;
    applyProofs(report, [
      {
        id: 'p', target: 'route:POST /o', kind: 'route', label: 'PROVEN', reason: 'r', inputsTried: 1, controls: { old: yes, new: yes }, reproduction: repeats(5), test: '', durationMs: 0,
        example: { kind: 'scenario', scenario: { name: '', origin: 'recorded', clock: '', steps: [] }, step: null, old: [], new: [], originalSteps: 0, database: [{ table: 'Invoice', kind: 'changed', key: 'id=1', before: {}, after: {}, columns: ['tax'] }] },
      },
    ]);
    expect(report.nodes.map((item) => item.label)).toEqual(['PROVEN', 'PROVEN', 'PROVEN', 'POSSIBLE', 'POSSIBLE']);
  });
  test('unstable results never prove a table', () => {
    const report = { nodes: [node('route:POST /o', { kind: 'route' }), node('table:Invoice')], proofs: [] as Proof[] } as unknown as Report;
    applyProofs(report, [{ id: 'p', target: 'route:POST /o', kind: 'route', label: 'UNSTABLE', reason: '', inputsTried: 1, controls: { old: no, new: yes }, reproduction: null, test: null, durationMs: 0, example: null }]);
    expect(report.nodes.map((item) => item.label)).toEqual(['UNSTABLE', 'POSSIBLE']);
  });
  test('ranking prefers tests that ran the change, then the focused ones', () => {
    const tests = ['wide', 'focused', 'reach', 'none'].map((id) => node(id, { kind: 'test', layer: 'test', label: id === 'none' ? 'NO KNOWN PATH' : 'POSSIBLE' }));
    expect(rankTests(tests, new Map([['wide', 30], ['focused', 1]])).map((item) => item.id)).toEqual(['focused', 'wide', 'reach']);
  });
});
