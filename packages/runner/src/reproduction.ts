import { toSource } from '../harness/codec.mjs';
import type { FunctionTarget, ProjectConfig } from '@butterfly/analyzer';
import type { Outcome, Scenario, StepResult } from './report.ts';

function unwrap(value: any): unknown {
  return value && typeof value === 'object' && value.$ === 'with-arguments' ? value.v : value;
}

function quoted(text: string): string {
  return JSON.stringify(text);
}

export function callText(target: FunctionTarget, args: readonly unknown[]): string {
  return `${target.exportName}(${args.map((arg) => toSource(arg)).join(', ')})`;
}

/** A test that passes on the old code and fails on the new code. */
export function functionTest(target: FunctionTarget, args: readonly unknown[], old: Outcome): string {
  const call = callText(target, args);
  const lines = [
    "import { expect, test } from 'vitest';",
    `import { ${target.exportName} } from ${quoted(`../${target.file}`)};`,
    '',
    `test(${quoted(`${target.exportName} keeps its result`)}, async () => {`,
  ];
  if (old.status === 'threw') {
    const message = (old.value as { message?: string })?.message ?? '';
    lines.push(`  await expect(async () => ${call}).rejects.toThrow(${quoted(message)});`);
  } else if (old.status === 'timeout') {
    lines.push(`  // The old code did not finish for this input.`, `  expect(await ${call}).toBeDefined();`);
  } else {
    lines.push(`  expect(await ${call}).toEqual(${toSource(unwrap(old.value), '  ')});`);
  }
  lines.push('});', '');
  return lines.join('\n');
}

export function scenarioTest(config: ProjectConfig, scenario: Scenario, step: number | null, old: readonly StepResult[]): string {
  const app = config.app!;
  const lines = [
    "import { afterEach, expect, test, vi } from 'vitest';",
    `import { ${app.export} } from ${quoted(`../${app.module}`)};`,
    '',
    '// DATABASE_URL must point at a database with the migrations and seed data applied.',
    'afterEach(() => vi.useRealTimers());',
    '',
    `test(${quoted(`${scenario.name} keeps its responses`)}, async () => {`,
    `  vi.useFakeTimers({ toFake: ['Date'], now: new Date(${quoted(scenario.clock)}) });`,
    `  const app = await ${app.export}();`,
    '  try {',
  ];
  scenario.steps.forEach((item, i) => {
    const payload = item.body === undefined ? '' : `, payload: ${toSource(item.body, '    ')}`;
    const call = `await app.inject({ method: ${quoted(item.method)}, url: ${quoted(item.url)}${payload} })`;
    const check = step === i || (step === null && i === scenario.steps.length - 1);
    if (!check) {
      lines.push(`    ${call};`);
      return;
    }
    lines.push(`    const response = ${call};`, `    expect(response.statusCode).toBe(${old[i]?.status ?? 200});`);
    if (step !== null && old[i]?.body !== null) lines.push(`    expect(response.json()).toEqual(${toSource(old[i]!.body, '    ')});`);
  });
  lines.push('  } finally {', '    await app.close();', '  }', '});', '');
  return lines.join('\n');
}
