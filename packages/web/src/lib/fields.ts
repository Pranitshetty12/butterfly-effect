export interface FieldChange {
  path: string;
  before: unknown;
  after: unknown;
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

/** The leaves that differ between two plain values. */
export function fieldChanges(before: unknown, after: unknown, path = '', limit = 12): FieldChange[] {
  if (before === after) return [];
  if (isObject(before) && isObject(after) && Array.isArray(before) === Array.isArray(after)) {
    const out: FieldChange[] = [];
    for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
      if (out.length >= limit) break;
      const next = Array.isArray(before) ? `${path}[${key}]` : path ? `${path}.${key}` : key;
      out.push(...fieldChanges(before[key], after[key], next, limit - out.length));
    }
    return out;
  }
  return [{ path: path || 'result', before, after }];
}
