import { portion } from './money.ts';

export type DiscountKind = 'percent' | 'fixed';

export interface DiscountRule {
  code: string;
  kind: DiscountKind;
  /** Percent as a whole number, or cents for a fixed discount. */
  value: number;
  minSpendCents: number;
  expiresAt: Date | null;
}

export type DiscountRefusal = 'below-minimum' | 'expired';

export function meetsMinimum(subtotalCents: number, minSpendCents: number): boolean {
  return subtotalCents >= minSpendCents;
}

export function isExpired(expiresAt: Date | null, at: Date): boolean {
  return expiresAt !== null && expiresAt.getTime() <= at.getTime();
}

export function refusal(rule: DiscountRule, subtotalCents: number, at: Date): DiscountRefusal | null {
  if (isExpired(rule.expiresAt, at)) return 'expired';
  if (!meetsMinimum(subtotalCents, rule.minSpendCents)) return 'below-minimum';
  return null;
}

/** Never discounts below zero. */
export function discountAmount(kind: DiscountKind, value: number, subtotalCents: number): number {
  const raw = kind === 'percent' ? portion(subtotalCents, value * 1000) : value;
  return Math.min(raw, subtotalCents);
}

const LOYALTY_PERCENT: Record<string, number> = { standard: 0, silver: 2, gold: 5 };

export function loyaltyPercent(tier: string): number {
  return LOYALTY_PERCENT[tier] ?? 0;
}
