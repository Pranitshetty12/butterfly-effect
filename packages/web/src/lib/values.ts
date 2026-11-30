import type { Report } from './labels.ts';

type Example = NonNullable<Report['proofs'][number]['example']>;
type Outcome = Extract<Example, { kind: 'function' }>['old'];

/** Turns the engine's wire format back into something readable. */
export function readable(value: unknown): unknown {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(readable);
  const item = value as Record<string, unknown>;
  switch (item.$) {
    case undefined:
      return Object.fromEntries(Object.entries(item).map(([key, inner]) => [key, readable(inner)]));
    case 'date':
      return `Date ${String(item.v)}`;
    case 'error':
      return `${String(item.name)}: ${String(item.message)}`;
    case 'object':
      return Object.fromEntries((item.v as [string, unknown][]).map(([key, inner]) => [key, readable(inner)]));
    case 'instance':
      return readable(item.v);
    case 'with-arguments':
      return { returned: readable(item.v), 'arguments afterwards': readable(item.args) };
    case 'bigint':
      return `${String(item.v)}n`;
    default:
      return item.v === undefined ? String(item.$) : `${String(item.$)} ${JSON.stringify(readable(item.v))}`;
  }
}

export function pretty(value: unknown): string {
  const plain = readable(value);
  return typeof plain === 'string' ? plain : (JSON.stringify(plain, null, 2) ?? 'undefined');
}

export function outcomeText(outcome: Outcome): string {
  if (outcome.status === 'timeout') return 'Did not finish';
  if (outcome.status === 'threw') return `Threw ${pretty(outcome.value)}`;
  return pretty(outcome.value);
}
