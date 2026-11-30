/** Fractions of a cent at or above this point round up. */
export const ROUNDING_POINT = 0.5;

/** Rounds a fractional number of cents to a whole number of cents. */
export function roundCents(amount: number): number {
  return Math.floor(amount + ROUNDING_POINT);
}

/** Takes a percentage of an amount, where 100% is 100_000. */
export function portion(cents: number, per100k: number): number {
  return roundCents((cents * per100k) / 100_000);
}

export function sumCents(values: readonly number[]): number {
  let total = 0;
  for (const value of values) total += value;
  return total;
}

/** Splits an amount over weights without losing or inventing a cent. */
export function allocate(cents: number, weights: readonly number[]): number[] {
  const totalWeight = sumCents(weights);
  if (totalWeight === 0) return weights.map(() => 0);
  let remaining = cents;
  let remainingWeight = totalWeight;
  return weights.map((weight) => {
    if (remainingWeight === 0) return 0;
    const share = roundCents((remaining * weight) / remainingWeight);
    remaining -= share;
    remainingWeight -= weight;
    return share;
  });
}

export function formatCents(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  return `${sign}$${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}
