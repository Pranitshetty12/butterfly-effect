import { same } from '../harness/codec.mjs';
import type { ProjectConfig, RouteInfo } from '@butterfly/analyzer';
import { compareDumps } from './database.ts';
import type { Dump } from './database.ts';
import { REPRODUCTIONS, decideLabel } from './functions.ts';
import type { Channels } from './functions.ts';
import type { Control, Proof, Reproduction, RowChange, Scenario, ScenarioExample, StepResult } from './report.ts';
import { scenarioTest } from './reproduction.ts';
import { routeOf } from './requests.ts';
import type { Sandbox, Side } from './sandbox.ts';

const SCENARIO_TIMEOUT = 20_000;
const CHUNK = 12;

/** Everything one run of a scenario produced. */
export interface Observation {
  ok: boolean;
  error: string | null;
  steps: StepResult[];
  database: Dump;
  coverage: [string, number, number][][];
}

export class ScenarioRunner {
  readonly #sandbox: Sandbox;
  readonly #channels: Channels;
  readonly #config: ProjectConfig;
  #counter = 0;
  executed = 0;

  constructor(sandbox: Sandbox, channels: Channels, config: ProjectConfig) {
    this.#sandbox = sandbox;
    this.#channels = channels;
    this.#config = config;
  }

  /** Runs scenarios on one side. Each gets its own new copy of the template database. */
  async run(side: Side, scenarios: readonly Scenario[], options: { coverage?: boolean } = {}): Promise<Observation[]> {
    const out: Observation[] = [];
    const app = this.#config.app!;
    for (let start = 0; start < scenarios.length; start += CHUNK) {
      const chunk = scenarios.slice(start, start + CHUNK);
      const names = chunk.map(() => `${side}_${++this.#counter}`);
      await this.#sandbox.createDatabases(side, names);
      let items: any[];
      try {
        items = await this.#channels[side].send({
          op: 'scenarios',
          fresh: true,
          perItem: app.isolation === 'process',
          timeoutMs: SCENARIO_TIMEOUT,
          items: chunk.map((scenario, i) => ({
            module: app.module,
            export: app.export,
            database: this.#sandbox.url(side, names[i]!),
            clock: scenario.clock,
            steps: scenario.steps,
            coverage: options.coverage ?? false,
          })),
        });
      } catch (error) {
        await this.#sandbox.drop(names);
        throw error;
      }
      const dumps = await this.#sandbox.dumpAndDrop(names);
      items.forEach((item, i) => {
        const error = item.timeout ? 'timed out' : (item.fatal ?? item.error ?? null);
        out.push({ ok: item.ok === true, error, steps: item.results ?? [], database: dumps.get(names[i]!) ?? {}, coverage: item.coverage ?? [] });
      });
      this.executed += chunk.length;
    }
    return out;
  }
}

/** What must match for two runs to count as the same behavior. */
export function behaviour(observation: Observation): unknown {
  return { ok: observation.ok, error: observation.ok ? null : observation.error?.split('\n')[0], steps: observation.steps, database: observation.database };
}

export interface Difference {
  steps: number[];
  database: RowChange[];
}

export function differenceOf(old: Observation, next: Observation): Difference | null {
  if (same(behaviour(old), behaviour(next))) return null;
  const steps: number[] = [];
  for (let i = 0; i < Math.max(old.steps.length, next.steps.length); i++) if (!same(old.steps[i] ?? null, next.steps[i] ?? null)) steps.push(i);
  return { steps, database: compareDumps(old.database, next.database) };
}

function controlsOf(a: readonly Observation[], b: readonly Observation[]): Control {
  for (let i = 0; i < a.length; i++) {
    if (!same(behaviour(a[i]!), behaviour(b[i]!))) return { runs: 2, agreed: false, detail: `Scenario ${i + 1} behaved differently when repeated` };
  }
  return { runs: 2, agreed: true, detail: null };
}

/**
 * Which routes a difference belongs to: every request whose answer differs, and
 * the request that first made the stored data differ.
 */
export function blame(routes: readonly RouteInfo[], scenario: Scenario, difference: Difference, writer: number | null = null): string[] {
  const ids = new Set<string>();
  for (const step of difference.steps) {
    const route = scenario.steps[step] && routeOf(routes, scenario.steps[step]);
    if (route) ids.add(route.id);
  }
  if (writer !== null) {
    const route = scenario.steps[writer] && routeOf(routes, scenario.steps[writer]);
    if (route) ids.add(route.id);
  } else if (ids.size === 0 && difference.database.length > 0) {
    for (let i = scenario.steps.length - 1; i >= 0; i--) {
      const step = scenario.steps[i]!;
      const route = step.method === 'GET' ? null : routeOf(routes, step);
      if (route) {
        ids.add(route.id);
        break;
      }
    }
  }
  return [...ids];
}

/** Smaller versions of a scenario, most aggressive first. */
export function shrinkCandidates(scenario: Scenario): Scenario[] {
  const out: Scenario[] = [];
  const { steps } = scenario;
  const make = (next: Scenario['steps']): void => {
    if (next.length > 0) out.push({ ...scenario, origin: 'shrunk', steps: next });
  };
  const last = steps.at(-1)!;
  if (steps.slice(0, -1).some((step) => step.method === 'GET')) make([...steps.slice(0, -1).filter((step) => step.method !== 'GET'), last]);
  if (steps.length > 2) {
    const half = Math.ceil(steps.length / 2);
    make(steps.slice(0, half));
    make(steps.slice(half));
  }
  for (let i = 0; i < steps.length; i++) make(steps.filter((_, j) => j !== i));
  steps.forEach((step, i) => {
    const replace = (body: unknown): void => make(steps.map((item, j) => (j === i ? { ...item, body } : item)));
    if (step.body && typeof step.body === 'object' && !Array.isArray(step.body)) {
      for (const [key, value] of Object.entries(step.body)) {
        if (typeof value !== 'number' || !Number.isInteger(value) || Math.abs(value) <= 1 || /id$/i.test(key)) continue;
        for (const smaller of new Set([1, Math.trunc(value / 2), value - Math.sign(value)])) {
          if (smaller !== value) replace({ ...step.body, [key]: smaller });
        }
      }
    }
  });
  return out;
}

const MAX_TRACED = 6;

/**
 * Finds the request that first made the stored data differ, by running every
 * prefix of the scenario. Only a few scenarios are traced: the shortest ones.
 */
async function traceWriters(runner: ScenarioRunner, found: readonly { i: number; scenario: Scenario; difference: Difference }[]): Promise<Map<number, number>> {
  const writers = new Map<number, number>();
  const traced = found
    .filter((item) => item.difference.database.length > 0)
    .sort((a, b) => a.scenario.steps.length - b.scenario.steps.length)
    .slice(0, MAX_TRACED);
  const jobs = traced.flatMap(({ i, scenario }) =>
    scenario.steps.flatMap((step, at) => (step.method === 'GET' ? [] : [{ i, at, scenario: { ...scenario, steps: scenario.steps.slice(0, at + 1) } }])),
  );
  if (jobs.length === 0) return writers;
  const list = jobs.map((job) => job.scenario);
  const [olds, news] = await Promise.all([runner.run('old', list), runner.run('new', list)]);
  jobs.forEach((job, j) => {
    if (!writers.has(job.i) && compareDumps(olds[j]!.database, news[j]!.database).length > 0) writers.set(job.i, job.at);
  });
  return writers;
}

interface Shrinking {
  target: string;
  scenario: Scenario;
  tried: number;
  done: boolean;
  /** The route was blamed for what it stored, not for what it answered. */
  stores: boolean;
}

/** Whether a smaller scenario still shows the difference that the target was blamed for. */
function keeps(routes: readonly RouteInfo[], scenario: Scenario, difference: Difference, item: Shrinking): boolean {
  if (!item.stores) return blame(routes, scenario, { ...difference, database: [] }).includes(item.target);
  const last = scenario.steps.at(-1);
  return difference.database.length > 0 && last !== undefined && routeOf(routes, last)?.id === item.target;
}

/** Shrinks every route's scenario together, so one pair of processes serves a whole round. */
async function shrinkAll(runner: ScenarioRunner, routes: readonly RouteInfo[], items: Shrinking[], budget = 30, perRound = 6): Promise<void> {
  for (;;) {
    const jobs = items
      .filter((item) => !item.done)
      .flatMap((item) => {
        const candidates = shrinkCandidates(item.scenario).slice(0, Math.min(perRound, budget - item.tried));
        if (candidates.length === 0) item.done = true;
        item.tried += candidates.length;
        return candidates.map((scenario) => ({ item, scenario }));
      });
    if (jobs.length === 0) return;
    const list = jobs.map((job) => job.scenario);
    const [olds, news] = await Promise.all([runner.run('old', list), runner.run('new', list)]);
    for (const item of new Set(jobs.map((job) => job.item))) {
      const next = jobs.findIndex((job, i) => {
        if (job.item !== item) return false;
        const difference = differenceOf(olds[i]!, news[i]!);
        return difference !== null && keeps(routes, job.scenario, difference, item);
      });
      if (next < 0) item.done = true;
      else item.scenario = jobs[next]!.scenario;
    }
  }
}

/** Steps after the first difference cannot have caused it. */
export function cutAfter(scenario: Scenario, step: number | undefined): Scenario {
  return step === undefined ? scenario : { ...scenario, origin: 'shrunk', steps: scenario.steps.slice(0, step + 1) };
}

/** Five attempts. Each one starts a new process per side and a new database per scenario. */
async function reproduceAll(runner: ScenarioRunner, scenarios: readonly Scenario[]): Promise<{ reproduction: Reproduction; old: Observation; next: Observation }[]> {
  const attempts: { old: Observation[]; next: Observation[] }[] = [];
  for (let i = 0; i < REPRODUCTIONS; i++) {
    const [old, next] = await Promise.all([runner.run('old', scenarios), runner.run('new', scenarios)]);
    attempts.push({ old, next });
  }
  return scenarios.map((_, i) => {
    const old = attempts[0]!.old[i]!;
    const next = attempts[0]!.next[i]!;
    const runs = attempts.map((attempt) => ({
      oldStable: same(behaviour(attempt.old[i]!), behaviour(old)),
      newStable: same(behaviour(attempt.next[i]!), behaviour(next)),
      differed: differenceOf(attempt.old[i]!, attempt.next[i]!) !== null,
    }));
    return { reproduction: { attempts: REPRODUCTIONS, differed: runs.filter((run) => run.differed && run.oldStable && run.newStable).length, runs }, old, next };
  });
}

export interface ScenarioProofs {
  proofs: Proof[];
  /** Function hits per route, from the new side. */
  hits: Map<string, [string, number, number][]>;
  failure: string | null;
}

export async function proveScenarios(
  runner: ScenarioRunner,
  config: ProjectConfig,
  routes: readonly RouteInfo[],
  impacted: ReadonlySet<string>,
  scenarios: readonly Scenario[],
  onProgress: (text: string) => void = () => {},
): Promise<ScenarioProofs> {
  const started = performance.now();
  const hits = new Map<string, [string, number, number][]>();
  if (scenarios.length === 0) return { proofs: [], hits, failure: null };
  onProgress(`Running ${scenarios.length} request sequences on both versions`);
  const [oldA, newA] = await Promise.all([runner.run('old', scenarios), runner.run('new', scenarios, { coverage: true })]);
  const broken = oldA.every((item) => !item.ok) ? oldA[0]!.error : null;
  if (broken) return { proofs: [], hits, failure: `The old app could not run: ${broken.split('\n')[0]}` };
  onProgress('Repeating every sequence as a control');
  const [oldB, newB] = await Promise.all([runner.run('old', scenarios), runner.run('new', scenarios)]);

  scenarios.forEach((scenario, i) => {
    newA[i]!.coverage.forEach((step, j) => {
      const route = scenario.steps[j] && routeOf(routes, scenario.steps[j]);
      if (route) hits.set(route.id, [...(hits.get(route.id) ?? []), ...step]);
    });
  });

  const found = scenarios.flatMap((scenario, i) => {
    const difference = differenceOf(oldA[i]!, newA[i]!);
    return difference ? [{ i, scenario, difference }] : [];
  });
  if (found.length > 0) onProgress('Finding which request first stored something different');
  const writers = await traceWriters(runner, found);

  const proofs: Proof[] = [];
  const pending: { base: Proof; controls: NonNullable<Proof['controls']>; original: Scenario; work: Shrinking }[] = [];
  for (const route of routes) {
    if (!impacted.has(route.id)) continue;
    const using = scenarios.map((_, i) => i).filter((i) => scenarios[i]!.steps.some((step) => routeOf(routes, step)?.id === route.id));
    const base: Proof = {
      id: `proof:${route.id}`, target: route.id, kind: 'route', label: 'UNKNOWN', reason: 'No recorded or generated request reaches this route.',
      inputsTried: using.length, controls: null, reproduction: null, example: null, test: null, durationMs: 0,
    };
    if (using.length === 0) {
      proofs.push(base);
      continue;
    }
    const pick = (list: readonly Observation[]): Observation[] => using.map((i) => list[i]!);
    const controls = { old: controlsOf(pick(oldA), pick(oldB)), new: controlsOf(pick(newA), pick(newB)) };
    const differing = using
      .map((i) => ({ i, difference: differenceOf(oldA[i]!, newA[i]!) }))
      .filter((item) => item.difference && blame(routes, scenarios[item.i]!, item.difference, writers.get(item.i) ?? null).includes(route.id))
      .sort((a, b) => scenarios[a.i]!.steps.length - scenarios[b.i]!.steps.length);
    if (differing.length === 0 || !controls.old.agreed || !controls.new.agreed) {
      proofs.push({ ...base, ...decideLabel(controls, false, null), controls });
      continue;
    }
    const cut = differing
      .map((item) => {
        const original = scenarios[item.i]!;
        const answered = item.difference!.steps.find((step) => routeOf(routes, original.steps[step]!)?.id === route.id);
        return { original, stores: answered === undefined, scenario: cutAfter(original, answered ?? writers.get(item.i)) };
      })
      .sort((a, b) => Number(a.stores) - Number(b.stores) || a.scenario.steps.length - b.scenario.steps.length)[0]!;
    pending.push({ base, controls, original: cut.original, work: { target: route.id, scenario: cut.scenario, tried: 0, done: false, stores: cut.stores } });
  }
  if (pending.length > 0) {
    onProgress(`Shrinking differences on ${pending.length} routes`);
    await shrinkAll(runner, routes, pending.map((item) => item.work));
    onProgress(`Repeating ${pending.length} differences ${REPRODUCTIONS} times`);
    const results = await reproduceAll(runner, pending.map((item) => item.work.scenario));
    pending.forEach(({ base, controls, original, work }, i) => {
      const { reproduction, old, next } = results[i]!;
      const { scenario } = work;
      const difference = differenceOf(old, next);
      const step = difference?.steps.find((index) => routeOf(routes, scenario.steps[index]!)?.id === work.target) ?? null;
      const example: ScenarioExample = {
        kind: 'scenario', scenario, step, old: old.steps, new: next.steps, database: difference?.database ?? [], originalSteps: original.steps.length,
      };
      proofs.push({
        ...base,
        ...decideLabel(controls, true, reproduction),
        inputsTried: base.inputsTried + work.tried,
        controls,
        reproduction,
        example,
        test: scenarioTest(config, scenario, step, old.steps),
      });
    });
  }
  const total = Math.round(performance.now() - started);
  for (const proof of proofs) proof.durationMs = Math.round(total / proofs.length);
  return { proofs, hits, failure: null };
}
