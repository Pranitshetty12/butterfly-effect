import { expect, test } from 'vitest';
import { compactReport, expandReport } from '../src/compact.ts';
import type { Report } from '../src/report.ts';

test('compact reports expand to the same report', () => {
  const report = { sources: { 'a.ts': { base: 'x', head: 'x' }, 'b.ts': { base: 'x', head: 'y' }, 'c.ts': { base: null, head: null } } } as unknown as Report;
  expect(compactReport(report).sources['a.ts']).toEqual({ both: 'x' });
  expect(expandReport(compactReport(report))).toEqual(report);
});
