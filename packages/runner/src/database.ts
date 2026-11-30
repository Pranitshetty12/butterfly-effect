import { same } from '../harness/codec.mjs';
import type { RowChange } from './report.ts';

export type Dump = Record<string, Record<string, unknown>[]>;

function keyColumns(rows: readonly Record<string, unknown>[]): string[] {
  const columns = Object.keys(rows[0] ?? {});
  if (columns.includes('id')) return ['id'];
  const ids = columns.filter((name) => /Id$|_id$|^code$|^position$/.test(name));
  const unique = (names: string[]): boolean => new Set(rows.map((row) => JSON.stringify(names.map((name) => row[name])))).size === rows.length;
  if (ids.length > 0 && unique(ids)) return ids;
  return columns;
}

/** Row by row differences between two dumps of the same tables. */
export function compareDumps(old: Dump, next: Dump): RowChange[] {
  const out: RowChange[] = [];
  for (const table of new Set([...Object.keys(old), ...Object.keys(next)])) {
    const before = old[table] ?? [];
    const after = next[table] ?? [];
    if (same(before, after)) continue;
    const keys = keyColumns([...before, ...after].length > 0 ? (before.length > 0 ? before : after) : []);
    const label = (row: Record<string, unknown>): string => keys.map((key) => `${key}=${JSON.stringify(row[key])}`).join(' ');
    const a = new Map(before.map((row) => [label(row), row]));
    const b = new Map(after.map((row) => [label(row), row]));
    for (const key of new Set([...a.keys(), ...b.keys()])) {
      const x = a.get(key) ?? null;
      const y = b.get(key) ?? null;
      if (x && y && same(x, y)) continue;
      const columns = x && y ? Object.keys({ ...x, ...y }).filter((name) => !same(x[name], y[name])) : Object.keys(x ?? y ?? {});
      out.push({ table, kind: x && y ? 'changed' : x ? 'removed' : 'added', key, before: x, after: y, columns });
    }
  }
  return out;
}
