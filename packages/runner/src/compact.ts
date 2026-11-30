import type { Report } from './report.ts';

export type CompactReport = Omit<Report, 'sources'> & { sources: Record<string, { base: string | null; head: string | null } | { both: string }> };

/** Unchanged files are stored once. */
export function compactReport(report: Report): CompactReport {
  const sources: CompactReport['sources'] = {};
  for (const [file, item] of Object.entries(report.sources)) sources[file] = item.base !== null && item.base === item.head ? { both: item.base } : item;
  return { ...report, sources };
}

export function expandReport(report: CompactReport): Report {
  const sources: Report['sources'] = {};
  for (const [file, item] of Object.entries(report.sources)) sources[file] = 'both' in item ? { base: item.both, head: item.both } : item;
  return { ...report, sources };
}
