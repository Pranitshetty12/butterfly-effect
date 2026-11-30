import { describe, expect, test } from 'vitest';
import { compareDumps } from '../src/database.ts';
import { databasePlan } from '../src/engine.ts';
import { lockfileProblem, sanitizePackageJson } from '../src/dependencies.ts';
import { NIGHT_CLOCK, parseRecording, planScenarios, routeOf } from '../src/requests.ts';
import { shrinkCandidates } from '../src/scenarios.ts';
import type { Scenario } from '../src/report.ts';

const route = (method: string, path: string) => ({ id: `route:${method} ${path}`, method, path });
const routes = [route('GET', '/a'), route('GET', '/a/:id'), route('POST', '/a'), route('GET', '/b')];
const recorded: Scenario[] = [
  { name: 'r', origin: 'recorded', clock: 'x', steps: [{ method: 'POST', url: '/a', body: { n: 4, customerId: 9 } }, { method: 'GET', url: '/a/7?full=1' }] },
  { name: 'other', origin: 'recorded', clock: 'x', steps: [{ method: 'GET', url: '/b' }] },
];

describe('recordings', () => {
  test('drop anything malformed', () => {
    expect(parseRecording('nope')).toEqual([]);
    expect(parseRecording(JSON.stringify({ scenarios: [{ name: 'x', steps: [{ method: 'TRACE', url: '/a' }, { method: 'GET', url: 'http://evil' }] }] }))).toEqual([]);
    expect(parseRecording(JSON.stringify({ scenarios: [{ name: 'x', steps: [{ method: 'GET', url: '/a' }] }] }))).toHaveLength(1);
  });
  test('find their route', () => {
    expect(routeOf(routes, { method: 'GET', url: '/a/7?x=1' })?.path).toBe('/a/:id');
    expect(routeOf(routes, { method: 'DELETE', url: '/a' })).toBeNull();
  });
});

describe('plan', () => {
  const plan = planScenarios(routes, recorded, new Set(['route:GET /a', 'route:POST /a']), [40], 20);
  test('is the same every time', () => {
    expect(planScenarios(routes, recorded, new Set(['route:GET /a', 'route:POST /a']), [40], 20)).toEqual(plan);
  });
  test('skips sessions that never touch an affected route', () => {
    expect(plan.some((item) => item.name.startsWith('other'))).toBe(false);
  });
  test('adds a night run, observers and generated sequences', () => {
    expect(plan.some((item) => item.clock === NIGHT_CLOCK)).toBe(true);
    expect(plan.find((item) => item.name.includes('read everything'))?.steps.at(-1)?.url).toBe('/a');
    expect(plan.filter((item) => item.name.startsWith('generated')).length).toBeGreaterThan(5);
  });
});

describe('scenario shrinking', () => {
  test('drops steps and lowers numbers but leaves ids alone', () => {
    const candidates = shrinkCandidates(recorded[0]!);
    expect(candidates.every((item) => item.steps.length > 0)).toBe(true);
    expect(candidates.some((item) => item.steps.length === 1)).toBe(true);
    expect(candidates.some((item) => (item.steps[0]!.body as any)?.n === 1)).toBe(true);
    expect(candidates.every((item) => item.steps.every((step) => ((step.body as any)?.customerId ?? 9) === 9))).toBe(true);
  });
});

describe('database', () => {
  test('matches rows by key and names the columns', () => {
    const old = { Invoice: [{ id: 1, taxCents: 36 }, { id: 2, taxCents: 5 }], Same: [] };
    const next = { Invoice: [{ id: 1, taxCents: 35 }, { id: 3, taxCents: 5 }], Same: [] };
    expect(compareDumps(old, next)).toMatchObject([
      { kind: 'changed', key: 'id=1', columns: ['taxCents'] },
      { kind: 'removed', key: 'id=2' },
      { kind: 'added', key: 'id=3' },
    ]);
  });
  test('new migrations run after the shared data', () => {
    const base = new Map([['m/1/migration.sql', 'A'], ['seed.sql', 'S']]);
    const head = new Map([['m/1/migration.sql', 'A2'], ['m/2/migration.sql', 'B'], ['seed.sql', 'S2']]);
    expect(databasePlan(base, head, 'm', 'seed.sql')).toEqual({ old: { migrations: ['A'], seed: 'S', after: [] }, new: { migrations: ['A'], seed: 'S', after: ['B'] } });
  });
});

describe('dependencies', () => {
  const lock = (item: object) => JSON.stringify({ lockfileVersion: 3, packages: { '': {}, 'node_modules/x': item } });
  const good = { resolved: 'https://registry.npmjs.org/x/-/x-1.tgz', integrity: 'sha512-x' };
  test('accepts the public registry only', () => {
    expect(lockfileProblem(lock(good))).toBeNull();
    for (const item of [{ ...good, resolved: 'git+ssh://x' }, { ...good, resolved: 'https://evil.test/x.tgz' }, { resolved: good.resolved }, { link: true }, {}]) {
      expect(lockfileProblem(lock(item))).not.toBeNull();
    }
    expect(lockfileProblem('{')).not.toBeNull();
    expect(lockfileProblem('{"lockfileVersion":1}')).not.toBeNull();
  });
  test('drops scripts', () => {
    expect(sanitizePackageJson('{"name":"x","scripts":{"preinstall":"rm -rf /"},"dependencies":{"a":"1"}}')).toBe('{"name":"x","dependencies":{"a":"1"}}');
  });
});
