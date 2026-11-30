import { expect, test } from 'vitest';
import { functionSupport } from '../src/index.ts';
import { graphOf } from './helpers.ts';

const g = graphOf({
  'src/a.ts': `export type Kind = 'x' | 'y';
export interface Line { price: number; note?: string; kind: Kind; tags: readonly string[] }
export function good(line: Line, at: Date, pair: [number, boolean], c: string | null, n = 1) { return 1; }
export const generic = <T extends { a: number }>(list: readonly T[]) => list;
export function callback(f: () => void) { f(); }
export function anything(a: any) { return a; }
export function none() { return 1; }
function hidden(a: number) { return a; }
export class Box { v = 1 }
export function box(b: Box) { return b; }
export function free<T>(t: T) { return t; }
export function map(m: Map<string, number>) { return m; }
export const rates = (r: Record<string, number>) => r;
export function rest(...n: number[]) { return n; }`,
});
const support = (name: string) => functionSupport(g, `src/a.ts#${name}`);

test('describes nested parameter types', () => {
  const result = support('good');
  expect(result.ok && result.target.params).toMatchObject([
    { name: 'line', shape: { t: 'object', props: [{ name: 'price', shape: { t: 'number' } }, { name: 'note', optional: true, shape: { t: 'string' } }, { name: 'kind', shape: { t: 'union' } }, { name: 'tags', shape: { t: 'array', of: { t: 'string' } } }] } },
    { shape: { t: 'date' } },
    { shape: { t: 'tuple' } },
    { shape: { t: 'union' } },
    { name: 'n', optional: true, shape: { t: 'number' } },
  ]);
});

test('uses the constraint of a generic and the value of a record', () => {
  expect(support('generic').ok).toBe(true);
  expect(support('rates')).toMatchObject({ ok: true, target: { params: [{ shape: { t: 'record', of: { t: 'number' } } }] } });
});

test.each([
  ['callback', 'takes a function'],
  ['anything', 'any'],
  ['none', 'no input'],
  ['hidden', 'not exported'],
  ['box', 'instance of Box'],
  ['free', 'unconstrained'],
  ['map', 'takes a Map'],
  ['rest', 'rest parameter'],
])('refuses %s with a reason', (name, reason) => {
  const result = support(name);
  expect(result.ok).toBe(false);
  expect(!result.ok && result.reason).toContain(reason);
});
