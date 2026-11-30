import { describe, expect, test } from 'vitest';
import { allocate, formatCents, portion, roundCents, sumCents } from '../src/domain/money.ts';

describe('money', () => {
  test('rounds to the nearest cent', () => {
    expect(roundCents(10.4)).toBe(10);
    expect(roundCents(10.6)).toBe(11);
    expect(roundCents(12)).toBe(12);
  });

  test('takes a portion', () => {
    expect(portion(10_000, 8875)).toBe(888);
    expect(portion(0, 8875)).toBe(0);
  });

  test('adds up', () => {
    expect(sumCents([1, 2, 3])).toBe(6);
    expect(sumCents([])).toBe(0);
  });

  test('allocates without losing a cent', () => {
    expect(sumCents(allocate(1000, [3, 3, 3]))).toBe(1000);
    expect(allocate(100, [0, 0])).toEqual([0, 0]);
  });

  test('formats dollars', () => {
    expect(formatCents(1205)).toBe('$12.05');
    expect(formatCents(-5)).toBe('-$0.05');
  });
});
