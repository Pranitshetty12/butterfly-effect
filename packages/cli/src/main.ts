#!/usr/bin/env node
import { appendFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { analyzeChange, htmlReport, removeOwnRuns } from '@butterfly/runner';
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
    const report = await analyzeChange({
      repo: options.repo,
      base: options.base,
      head: options.head,
      prefix: options.project,
      staticOnly: options.staticOnly,
      onProgress: (_stage, detail) => {
        if (process.stderr.isTTY) process.stderr.write(`${printable(detail)}\n`);
      },
    });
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

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => void removeOwnRuns().finally(() => process.exit(130)));
  process.exitCode = await run(process.argv.slice(2));
}
