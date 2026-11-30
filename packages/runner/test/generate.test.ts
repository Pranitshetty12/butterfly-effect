import type { FunctionTarget, TypeShape } from '@butterfly/analyzer';
import fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import { argumentsFor, boundaryNumbers, equalise } from '../src/generate.ts';

const target = (shapes: TypeShape[], interesting: number[] = [], words: string[] = []): FunctionTarget => ({
  id: 'x', file: 'a.ts', exportName: 'f', params: shapes.map((shape, i) => ({ name: `p${i}`, shape, optional: false })), interesting, words,
});
const number: TypeShape = { t: 'number' };
const sample = (t: FunctionTarget) => fc.sample(argumentsFor(t), { numRuns: 250, seed: 5 });

describe('inputs', () => {
  test('land on a changed boundary', () => {
    expect(sample(target([number], [0.5, 0.49])).some(([n]) => Math.floor((n as number) + 0.5) !== Math.floor((n as number) + 0.49))).toBe(true);
  });
  test('reach a large threshold exactly and on both sides', () => {
    const values = new Set(sample(target([number, number], [7500])).map(([n]) => n));
    for (const n of [7499, 7500, 7501]) expect(values.has(n)).toBe(true);
  });
  test('try equal arguments, including dates inside objects', () => {
    const rule: TypeShape = { t: 'object', props: [{ name: 'until', optional: false, shape: { t: 'union', of: [{ t: 'date' }, { t: 'literal', value: null }] } }] };
    const hits = sample(target([rule, { t: 'date' }])).filter(([r, at]) => (r as { until: Date | null }).until?.getTime() === (at as Date).getTime());
    expect(hits.length).toBeGreaterThan(5);
  });
  test('use the words of the code', () => {
    expect(sample(target([{ t: 'string' }], [], ['gold'])).some(([s]) => s === 'gold')).toBe(true);
  });
  test('are the same every time', () => {
    expect(sample(target([number, { t: 'array', of: number }], [3]))).toEqual(sample(target([number, { t: 'array', of: number }], [3])));
  });
});

test('equalising never mixes kinds and never touches the original', () => {
  const t = target([number, { t: 'date' }, number]);
  const args = [1, new Date(5), 2];
  fc.assert(
    fc.property(fc.nat(50), fc.nat(50), (a, b) => {
      const [x, at, y] = equalise(t, args, a, b);
      return typeof x === 'number' && at instanceof Date && typeof y === 'number' && args[0] === 1 && args[2] === 2;
    }),
  );
});

test('boundaries include neighbours, complements and the gap between', () => {
  expect(boundaryNumbers([10, 0.4, 0.5])).toEqual(expect.arrayContaining([9, 10, 11, 0.45, 0.6, 0.5]));
});
