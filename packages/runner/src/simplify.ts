import type { TypeShape } from '@butterfly/analyzer';

/** Works on encoded values, so it can be shared by every input type. */

const isPlain = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value) && !('$' in value);

/** Lower is easier for a person to read and believe. */
export function complexity(value: unknown): number {
  if (value === null || value === true || value === false) return 1;
  if (typeof value === 'number') {
    const odd = (value < 0 ? 40 : 0) + (Number.isInteger(value) ? 0 : 20 + String(value).length * 2);
    return 1 + odd + Math.log2(1 + Math.abs(value));
  }
  if (typeof value === 'string') return 1 + value.length;
  if (Array.isArray(value)) return 4 + value.reduce<number>((sum, item) => sum + 2 + complexity(item), 0);
  if (isPlain(value)) return 2 + Object.values(value).reduce<number>((sum, item) => sum + 1 + complexity(item), 0);
  return 5;
}

function simplerNumbers(value: number): number[] {
  const out = [0, 1, Math.abs(value), Math.round(value), Math.trunc(value), Math.round(value * 2) / 2, Math.round(value * 100) / 100, Math.trunc(value / 2), Math.trunc(value / 10), value - 1, value - 10, value - 100];
  return [...new Set(out)].filter((item) => Number.isFinite(item) && complexity(item) < complexity(value));
}

function fits(value: unknown, shape: TypeShape): boolean {
  switch (shape.t) {
    case 'number':
      return typeof value === 'number';
    case 'string':
      return typeof value === 'string';
    case 'boolean':
      return typeof value === 'boolean';
    case 'literal':
      return value === shape.value;
    case 'array':
    case 'tuple':
      return Array.isArray(value);
    case 'object':
    case 'record':
      return isPlain(value);
    case 'union':
      return shape.of.some((item) => fits(value, item));
    default:
      return typeof value === 'object' && value !== null && '$' in value;
  }
}

/** One-step simplifications that still have the declared type. */
export function simpler(value: unknown, shape: TypeShape): unknown[] {
  switch (shape.t) {
    case 'number':
      return typeof value === 'number' ? simplerNumbers(value) : [];
    case 'string':
      return typeof value === 'string' && value !== '' ? ['', value.slice(0, Math.floor(value.length / 2)), value.slice(1)].filter((item) => item.length < value.length) : [];
    case 'union': {
      const literals = shape.of.flatMap((item) => (item.t === 'literal' ? [item.value as unknown] : []));
      const within = shape.of.find((item) => item.t !== 'literal' && fits(value, item));
      return [...literals.filter((item) => complexity(item) < complexity(value)), ...(within ? simpler(value, within) : [])];
    }
    case 'array': {
      if (!Array.isArray(value)) return [];
      const out: unknown[] = value.map((_, i) => value.filter((_, j) => j !== i));
      value.forEach((item, i) => {
        for (const next of simpler(item, shape.of)) out.push(value.map((other, j) => (j === i ? next : other)));
      });
      return out;
    }
    case 'tuple':
      return Array.isArray(value) ? value.flatMap((item, i) => simpler(item, shape.of[i]!).map((next) => value.map((other, j) => (j === i ? next : other)))) : [];
    case 'record':
      return isPlain(value)
        ? Object.entries(value).flatMap(([key, item]) => [
            Object.fromEntries(Object.entries(value).filter(([other]) => other !== key)),
            ...simpler(item, shape.of).map((next) => ({ ...value, [key]: next })),
          ])
        : [];
    case 'object':
      return isPlain(value)
        ? shape.props.flatMap((prop) => (prop.name in value ? simpler(value[prop.name], prop.shape).map((next) => ({ ...value, [prop.name]: next })) : []))
        : [];
    default:
      return [];
  }
}

/** Keeps the argument list itself the same length. */
export function simplerArguments(args: readonly unknown[], shapes: readonly TypeShape[]): unknown[][] {
  return args.flatMap((item, i) => simpler(item, shapes[i]!).map((next) => args.map((other, j) => (j === i ? next : other))));
}

/** Greedily simplifies while the batch test keeps finding a difference. */
export async function minimize(
  start: unknown[],
  shapes: readonly TypeShape[],
  differs: (batch: unknown[][]) => Promise<boolean[]>,
  budget = 900,
): Promise<{ args: unknown[]; steps: number }> {
  let current = start;
  let steps = 0;
  let spent = 0;
  while (spent < budget) {
    const candidates = simplerArguments(current, shapes)
      .sort((a, b) => complexity(a) - complexity(b))
      .slice(0, 80);
    if (candidates.length === 0) break;
    spent += candidates.length;
    const results = await differs(candidates);
    const next = candidates.find((_, i) => results[i]);
    if (!next) break;
    current = next;
    steps++;
  }
  return { args: current, steps };
}
