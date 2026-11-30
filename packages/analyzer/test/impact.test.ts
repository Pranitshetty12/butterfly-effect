import { describe, expect, test } from 'vitest';
import { compare } from './helpers.ts';

const chain = (value: number, extra = '') => ({
  'src/a.ts': `export const k = ${value};\nexport const a = () => k;`,
  'src/b.ts': `import { a } from './a.ts';\nexport const b = () => a();`,
  'src/c.ts': `import { b } from './b.ts';\nexport const c = () => b();\nexport const lone = () => 1;${extra}`,
});

describe('reach', () => {
  test('explains the shortest path', () => {
    const { impacts } = compare(chain(1), chain(2));
    const c = impacts.get('src/c.ts#c')!;
    expect(c.reach).toBe('reachable');
    expect(c.path.map((edge) => edge.to)).toEqual(['src/a.ts#a', 'src/b.ts#b', 'src/c.ts#c']);
    expect(impacts.get('src/a.ts#k')!.reach).toBe('changed');
  });

  test('unrelated code has no known path', () => {
    expect(compare(chain(1), chain(2)).impacts.get('src/c.ts#lone')!.reach).toBe('none');
  });

  test('removed code still reaches its old dependents', () => {
    const before = chain(1);
    const after = { ...chain(1), 'src/b.ts': 'export const b = () => 5;' };
    const gone = { ...after, 'src/a.ts': 'export const k = 1;' };
    const { impacts, changes } = compare(before, gone);
    expect(changes.map((change) => change.id)).toContain('src/a.ts#a');
    expect(impacts.get('src/c.ts#c')!.reach).toBe('reachable');
  });

  test('a type-only change reaches nothing', () => {
    const before = { 'src/a.ts': 'export type T = 1;\nexport const f = (t: T) => t;' };
    const after = { 'src/a.ts': 'export type T = 2;\nexport const f = (t: T) => t;' };
    expect(compare(before, after).impacts.get('src/a.ts#f')!.reach).toBe('none');
  });
});

describe('arguments', () => {
  const files = (value: number) => ({
    'src/a.ts': `export const rate = () => ${value};
let saved = 0;
export const store = (n: number) => { saved = n; return 1; };
export const readSaved = () => saved;
export const relay = (n: number) => store(n);
export const work = () => { const r = rate(); return relay(r * 2); };
export const other = () => relay(5);
export const plain = (n: number) => { rate(); return unrelated(n); };
export const unrelated = (n: number) => n;`,
  });
  const { impacts } = compare(files(1), files(2));
  const reach = (name: string) => impacts.get(`src/a.ts#${name}`)!.reach;

  test('a computed argument carries influence into the callee and what it stores', () => {
    expect(['relay', 'store', 'saved', 'readSaved'].map(reach)).toEqual(['reachable', 'reachable', 'reachable', 'reachable']);
  });
  test('but not back out to the other callers', () => {
    expect(reach('other')).toBe('none');
  });
  test('a parameter handed straight on carries nothing new', () => {
    expect(reach('unrelated')).toBe('none');
  });
});

describe('UNKNOWN', () => {
  const dynamic = (value: number, body: string) => ({
    ...chain(value),
    'src/d.ts': `${body}\nexport const down = () => d();`,
  });

  test.each([
    ['eval', 'export const d = () => eval("1");'],
    ['new Function', 'export const d = () => new Function("return 1")();'],
    ['computed call', 'export const d = (o: Record<string, () => number> = {}, k = "x") => o[k]!();'],
    ['call through any', 'const o = {};\nexport const d = () => (o as any).go();'],
    ['Reflect', 'export const d = () => Reflect.apply(Math.max, null, []);'],
    ['dynamic import', 'export const d = (p = "x") => import(p);'],
  ])('%s and everything after it is unknown, never "no known path"', (_name, body) => {
    const { impacts } = compare(dynamic(1, body), dynamic(2, body));
    expect(impacts.get('src/d.ts#d')!.reach).toBe('unknown');
    expect(impacts.get('src/d.ts#d')!.blindSpot).not.toBeNull();
    expect(impacts.get('src/d.ts#down')!.reach).toBe('unknown');
    expect(impacts.get('src/c.ts#lone')!.reach).toBe('none');
  });

  test('a computed lookup in a known table is followed, not unknown', () => {
    const body = "import { a } from './a.ts';\nconst table = { x: a };\nexport const d = (k: 'x' = 'x') => table[k]();";
    expect(compare(dynamic(1, body), dynamic(2, body)).impacts.get('src/d.ts#d')!.reach).toBe('reachable');
  });

  test('an unresolved import hides its whole file', () => {
    const body = "import { x } from './missing.ts';\nexport const d = () => x();";
    expect(compare(dynamic(1, body), dynamic(2, body)).impacts.get('src/d.ts#d')!.reach).toBe('unknown');
  });

  test('a dependency change makes every unreached node unknown', () => {
    const before = { ...chain(1), 'package.json': '{"dependencies":{"x":"1"}}' };
    const after = { ...chain(1), 'package.json': '{"dependencies":{"x":"2"}}' };
    expect([...compare(before, after).impacts.values()].every((impact) => impact.reach === 'unknown')).toBe(true);
  });

  test('no change means nothing is unknown', () => {
    const body = 'export const d = () => eval("1");';
    expect(compare(dynamic(1, body), dynamic(1, body)).impacts.get('src/d.ts#d')!.reach).toBe('none');
  });
});
