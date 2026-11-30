import type { TypeShape } from '@butterfly/analyzer';
import fc from 'fast-check';
import { expect, test } from 'vitest';
import { complexity, minimize, simpler } from '../src/simplify.ts';

const number: TypeShape = { t: 'number' };
const string: TypeShape = { t: 'string' };
const list: TypeShape = { t: 'array', of: { t: 'object', props: [{ name: 'a', shape: number, optional: false }, { name: 'note', shape: string, optional: false }] } };
const search = (start: unknown[], shapes: TypeShape[], test: (args: any[]) => boolean) => minimize(start, shapes, async (batch) => batch.map(test));

test('every step is simpler, so shrinking always ends', () => {
  const value = fc.array(fc.record({ a: fc.oneof(fc.integer(), fc.double({ noNaN: true, min: -1e9, max: 1e9 })), note: fc.string() }), { maxLength: 4 });
  fc.assert(fc.property(value, (items) => simpler(items, list).every((next) => complexity(next) < complexity(items))));
});

test('finds the smallest amount that rounds differently', async () => {
  const { args } = await search([4321.5], [number], ([n]) => Math.floor(n + 0.5) !== Math.floor(n + 0.49));
  expect(args).toEqual([0.5]);
});

test('prefers plain positive whole numbers', async () => {
  expect((await search([-4991], [number], ([n]) => Math.abs(n) > 3)).args).toEqual([4]);
});

test('drops list items and fields that do not matter', async () => {
  const { args } = await search([[{ a: 9, note: 'hello' }, { a: 2, note: 'x' }]], [list], ([items]) => items.some((item: any) => item.a >= 5));
  expect(args).toEqual([[{ a: 5, note: '' }]]);
});

test('never leaves the declared type', async () => {
  const region: TypeShape = { t: 'union', of: [{ t: 'literal', value: 'TX' }, { t: 'literal', value: 'NEWYORK' }, { t: 'literal', value: null }] };
  expect((await search(['NEWYORK', 'abc'], [region, string], ([r]) => r !== null)).args).toEqual(['TX', '']);
  expect((await search([1, 2], [number, number], () => true)).args).toEqual([0, 0]);
});
