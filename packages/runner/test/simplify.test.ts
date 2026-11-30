import fc from 'fast-check';
import { expect, test } from 'vitest';
import { complexity, minimize, simpler } from '../src/simplify.ts';

const search = (start: unknown[], test: (args: any[]) => boolean) => minimize(start, async (batch) => batch.map(test));

test('every step is simpler, so shrinking always ends', () => {
  fc.assert(fc.property(fc.jsonValue({ maxDepth: 3 }), (value) => simpler(value).every((next) => complexity(next) < complexity(value))));
});

test('finds the smallest amount that rounds differently', async () => {
  const { args } = await search([4321.5], ([n]) => Math.floor(n + 0.5) !== Math.floor(n + 0.49));
  expect(args).toEqual([0.5]);
});

test('prefers plain positive whole numbers', async () => {
  const { args } = await search([-4991], ([n]) => Math.abs(n) > 3);
  expect(args).toEqual([4]);
});

test('drops list items and fields that do not matter', async () => {
  const { args } = await search([[{ a: 9, note: 'hello' }, { a: 2, note: 'x' }]], ([list]) => list.some((item: any) => item.a >= 5));
  expect(args).toEqual([[{ a: 5, note: '' }]]);
});

test('never drops an argument', async () => {
  expect((await search([1, 2], () => true)).args).toHaveLength(2);
});
