import { expect, test } from 'vitest';
import { median, percent, wilson } from '../src/stats.ts';

test('matches a published Wilson interval', () => {
  const interval = wilson(81, 263)!;
  expect(interval.low).toBeCloseTo(0.2553, 3);
  expect(interval.high).toBeCloseTo(0.3662, 3);
});

test('never leaves 0 to 1 and never claims certainty', () => {
  expect(wilson(0, 10)!.low).toBe(0);
  expect(wilson(0, 10)!.high).toBeGreaterThan(0.2);
  expect(wilson(10, 10)!.high).toBeCloseTo(1, 12);
  expect(wilson(10, 10)!.low).toBeLessThan(0.8);
  expect(wilson(0, 0)).toBeNull();
  expect(percent(0, 0)).toBe('none to measure');
});

test('median of odd and even lists', () => {
  expect(median([3, 1, 2])).toBe(2);
  expect(median([4, 1, 2, 3])).toBe(2.5);
});
