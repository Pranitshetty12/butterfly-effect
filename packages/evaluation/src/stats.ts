export interface Interval {
  value: number;
  low: number;
  high: number;
}

/** Wilson score interval at 95%. Behaves sensibly for small counts and for 0% and 100%. */
export function wilson(hits: number, total: number): Interval | null {
  if (total === 0) return null;
  const z = 1.959964;
  const p = hits / total;
  const d = 1 + (z * z) / total;
  const centre = (p + (z * z) / (2 * total)) / d;
  const half = (z * Math.sqrt((p * (1 - p)) / total + (z * z) / (4 * total * total))) / d;
  return { value: p, low: Math.max(0, centre - half), high: Math.min(1, centre + half) };
}

export function percent(hits: number, total: number): string {
  const interval = wilson(hits, total);
  if (!interval) return 'none to measure';
  const show = (n: number): string => `${(n * 100).toFixed(1)}%`;
  return `${show(interval.value)} (${hits}/${total}; 95% ${show(interval.low)} to ${show(interval.high)})`;
}

export function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length === 0 ? NaN : sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}
