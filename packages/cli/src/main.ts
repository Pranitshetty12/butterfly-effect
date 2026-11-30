#!/usr/bin/env node
import { appendFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { compareRevisions } from '@butterfly/analyzer';
import { htmlReport, staticReport } from '@butterfly/runner';
import type { Report } from '@butterfly/runner';
import { USAGE, UsageError, parse } from './args.ts';
import type { AnalyzeOptions } from './args.ts';
import { markdownSummary, printable, textReport } from './text.ts';

export function exitCode(report: Report, failOn: AnalyzeOptions['failOn']): number {
  if (failOn === 'never') return 0;
  const bad = new Set<string>(['PROVEN']);
  if (failOn === 'unstable' || failOn === 'unknown') bad.add('UNSTABLE');
  if (failOn === 'unknown') bad.add('UNKNOWN');
  return report.nodes.some((node) => bad.has(node.label)) ? 1 : 0;
}

export async function run(argv: readonly string[]): Promise<number> {
  let options: AnalyzeOptions;
  try {
    options = parse(argv);
  } catch (error) {
    if (!(error instanceof UsageError)) throw error;
    process.stderr.write(`${printable(error.message)}\n\n${USAGE}`);
    return 2;
  }
  try {
    const comparison = await compareRevisions(options.repo, options.base, options.head, options.project);
    const report = staticReport(comparison, { base: options.base, head: options.head });
    if (options.json) writeFileSync(options.json, JSON.stringify(report));
    if (options.html) writeFileSync(options.html, htmlReport(report));
    if (options.summary) appendFileSync(options.summary, markdownSummary(report));
    process.stdout.write(textReport(report));
    return exitCode(report, options.failOn);
  } catch (error) {
    process.stderr.write(`Analysis failed: ${printable((error as Error).message)}\n`);
    return 3;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exitCode = await run(process.argv.slice(2));
