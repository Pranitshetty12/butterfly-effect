import fc from 'fast-check';
import { same } from '../harness/codec.mjs';
import { encode } from '../harness/codec.mjs';
import type { FunctionTarget } from '@butterfly/analyzer';
import { argumentsFor } from './generate.ts';
import type { Control, Outcome, Proof, Reproduction } from './report.ts';
import { callText, functionTest } from './reproduction.ts';
import type { Channel, Job } from './sandbox.ts';

export interface Channels {
  old: Channel;
  new: Channel;
}

export const REPRODUCTIONS = 5;
const SEED = 20_260_305;
const CALL_TIMEOUT = 2_000;

interface RawOutcome {
  status?: 'value' | 'threw';
  value?: unknown;
  timeout?: boolean;
  fatal?: string;
}

class FatalError extends Error {}

export function toOutcome(raw: RawOutcome | null): Outcome {
  if (raw?.timeout) return { status: 'timeout', value: null };
  if (!raw || raw.fatal !== undefined) throw new FatalError(raw?.fatal ?? 'no result');
  return { status: raw.status!, value: raw.value };
}

/** Compares two lists of outcomes from the same code. */
export function controlOf(first: readonly Outcome[], second: readonly Outcome[]): Control {
  for (let i = 0; i < first.length; i++) {
    if (!same(first[i], second[i])) {
      return { runs: 2, agreed: false, detail: `Input ${i + 1} gave ${JSON.stringify(first[i])} and then ${JSON.stringify(second[i])}`.slice(0, 400) };
    }
  }
  return { runs: 2, agreed: true, detail: null };
}

export function functionJob(target: FunctionTarget, items: unknown[], fresh = false): Job {
  return { op: 'calls', module: target.file, export: target.exportName, items, timeoutMs: CALL_TIMEOUT, fresh };
}

async function call(channel: Channel, target: FunctionTarget, items: unknown[], fresh = false): Promise<Outcome[]> {
  return (await channel.send(functionJob(target, items, fresh))).map(toOutcome);
}

/** Runs the smallest input in five new processes per side. */
export async function reproduce(channels: Channels, target: FunctionTarget, args: unknown[], old: Outcome, fresh: Outcome): Promise<Reproduction> {
  const runs: Reproduction['runs'] = [];
  for (let i = 0; i < REPRODUCTIONS; i++) {
    const [a, b] = await Promise.all([call(channels.old, target, [args], true), call(channels.new, target, [args], true)]);
    runs.push({ oldStable: same(a[0], old), newStable: same(b[0], fresh), differed: !same(a[0], b[0]) });
  }
  return { attempts: REPRODUCTIONS, differed: runs.filter((run) => run.differed && run.oldStable && run.newStable).length, runs };
}

/** Decides a label. Controls come first: without them nothing can be proven. */
export function decideLabel(controls: { old: Control; new: Control }, found: boolean, reproduction: Reproduction | null): { label: Proof['label']; reason: string } {
  if (!controls.old.agreed) return { label: 'UNSTABLE', reason: 'The old code disagrees with itself, so a difference would prove nothing.' };
  if (!controls.new.agreed) return { label: 'UNSTABLE', reason: 'The new code disagrees with itself, so a difference would prove nothing.' };
  if (!found) return { label: 'POSSIBLE', reason: 'Old and new agreed on every input tried.' };
  if (!reproduction || reproduction.differed < reproduction.attempts || reproduction.attempts < REPRODUCTIONS) {
    return { label: 'UNSTABLE', reason: `The difference appeared in only ${reproduction?.differed ?? 0} of ${reproduction?.attempts ?? 0} repeats.` };
  }
  return { label: 'PROVEN', reason: `Old and new gave different results in ${reproduction.differed} of ${reproduction.attempts} new processes.` };
}

export async function proveFunction(channels: Channels, target: FunctionTarget, numRuns = 250): Promise<Proof> {
  const started = performance.now();
  const base: Proof = {
    id: `proof:${target.id}`, target: target.id, kind: 'function', label: 'UNKNOWN', reason: '', inputsTried: 0,
    controls: null, reproduction: null, example: null, test: null, durationMs: 0,
  };
  const finish = (patch: Partial<Proof>): Proof => ({ ...base, ...patch, durationMs: Math.round(performance.now() - started) });
  try {
    const arbitrary = argumentsFor(target).map((args) => encode(args) as unknown[]);
    const samples = fc.sample(arbitrary, { numRuns, seed: SEED });
    const [oldA, newA] = await Promise.all([call(channels.old, target, samples, true), call(channels.new, target, samples, true)]);
    const [oldB, newB] = await Promise.all([call(channels.old, target, samples, true), call(channels.new, target, samples, true)]);
    const controls = { old: controlOf(oldA, oldB), new: controlOf(newA, newB) };
    const first = samples.findIndex((_, i) => !same(oldA[i], newA[i]));
    if (first < 0 || !controls.old.agreed || !controls.new.agreed) {
      return finish({ ...decideLabel(controls, false, null), inputsTried: samples.length, controls });
    }
    const known = new Map<string, boolean>(samples.map((args, i) => [JSON.stringify(args), !same(oldA[i], newA[i])]));
    const differs = async (args: unknown[]): Promise<boolean> => {
      const key = JSON.stringify(args);
      const cached = known.get(key);
      if (cached !== undefined) return cached;
      const [a, b] = await Promise.all([call(channels.old, target, [args]), call(channels.new, target, [args])]);
      const result = !same(a[0], b[0]);
      known.set(key, result);
      return result;
    };
    const check = await fc.check(
      fc.asyncProperty(arbitrary, async (args) => !(await differs(args))),
      { seed: SEED, numRuns, endOnFailure: false, interruptAfterTimeLimit: 20_000 },
    );
    const smallest = check.counterexample?.[0] ?? samples[first]!;
    const [[oldOutcome], [newOutcome]] = await Promise.all([call(channels.old, target, [smallest], true), call(channels.new, target, [smallest], true)]);
    const reproduction = await reproduce(channels, target, smallest, oldOutcome!, newOutcome!);
    return finish({
      ...decideLabel(controls, true, reproduction),
      inputsTried: samples.length,
      controls,
      reproduction,
      example: {
        kind: 'function',
        args: smallest,
        argsText: callText(target, smallest),
        old: oldOutcome!,
        new: newOutcome!,
        shrinks: check.numShrinks,
        firstArgsText: callText(target, samples[first]!),
      },
      test: functionTest(target, smallest, oldOutcome!),
    });
  } catch (error) {
    if (error instanceof FatalError) return finish({ label: 'UNKNOWN', reason: `It could not be executed: ${error.message.split('\n')[0]}` });
    throw error;
  }
}
