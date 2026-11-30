import { expect, test } from 'vitest';
import { fieldChanges } from '../src/lib/fields.ts';

test('names only the leaves that differ', () => {
  const before = { tax: '$0.36', lines: [{ net: 4, tax: '$0.36' }], same: { deep: [1] } };
  const after = { tax: '$0.35', lines: [{ net: 4, tax: '$0.35' }], same: { deep: [1] } };
  expect(fieldChanges(before, after)).toEqual([
    { path: 'tax', before: '$0.36', after: '$0.35' },
    { path: 'lines[0].tax', before: '$0.36', after: '$0.35' },
  ]);
});

test('reports missing fields, changed types and whole values', () => {
  expect(fieldChanges({ a: 1 }, {})).toEqual([{ path: 'a', before: 1, after: undefined }]);
  expect(fieldChanges([1], { 0: 1 })).toHaveLength(1);
  expect(fieldChanges(1, 2)).toEqual([{ path: 'result', before: 1, after: 2 }]);
});

test('stops at the limit', () => {
  const many = Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`k${i}`, i]));
  expect(fieldChanges(many, {}, '', 5)).toHaveLength(5);
});
