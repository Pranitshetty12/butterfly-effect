import { expect, test } from 'vitest';
import { discountAmount, isExpired, loyaltyPercent, meetsMinimum, refusal } from '../src/domain/discount.ts';

const at = new Date('2026-01-10T12:00:00Z');
const rule = { code: 'T', kind: 'percent' as const, value: 10, minSpendCents: 5000, expiresAt: null };

test('refuses spend below the minimum', () => {
  expect(meetsMinimum(4000, 5000)).toBe(false);
  expect(refusal(rule, 4000, at)).toBe('below-minimum');
  expect(refusal(rule, 6000, at)).toBeNull();
});

test('refuses expired codes', () => {
  expect(isExpired(new Date('2025-01-01T00:00:00Z'), at)).toBe(true);
  expect(isExpired(null, at)).toBe(false);
});

test('never discounts below zero', () => {
  expect(discountAmount('fixed', 900, 500)).toBe(500);
  expect(discountAmount('percent', 10, 5000)).toBe(500);
});

test('loyalty tiers', () => {
  expect(loyaltyPercent('gold')).toBe(5);
  expect(loyaltyPercent('unheard-of')).toBe(0);
});
