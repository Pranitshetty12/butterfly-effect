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

/** Which route a difference belongs to. */
function blame(routes: readonly RouteInfo[], scenario: Scenario, difference: Difference): string[] {
  const ids = new Set<string>();
  for (const step of difference.steps) {
    const route = scenario.steps[step] && routeOf(routes, scenario.steps[step]);
    if (route) ids.add(route.id);
  }
  if (ids.size === 0 && difference.database.length > 0) {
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

async function shrink(
  runner: ScenarioRunner,
  routes: readonly RouteInfo[],
  start: Scenario,
  target: string,
  budget: number,
): Promise<{ scenario: Scenario; tried: number }> {
  let current = start;
  let tried = 0;
  while (tried < budget) {
    const candidates = shrinkCandidates(current).slice(0, Math.min(CHUNK, budget - tried));
    if (candidates.length === 0) break;
    tried += candidates.length;
    const [olds, news] = await Promise.all([runner.run('old', candidates), runner.run('new', candidates)]);
    const next = candidates.find((candidate, i) => {
      const difference = differenceOf(olds[i]!, news[i]!);
      return difference !== null && blame(routes, candidate, difference).includes(target);
    });
    if (!next) break;
    current = next;
  }
  return { scenario: current, tried };
}

async function reproduceScenario(runner: ScenarioRunner, scenario: Scenario): Promise<{ reproduction: Reproduction; old: Observation; next: Observation }> {
  const runs: Reproduction['runs'] = [];
  let first: { old: Observation; next: Observation } | null = null;
  for (let i = 0; i < REPRODUCTIONS; i++) {
    const [[old], [next]] = await Promise.all([runner.run('old', [scenario]), runner.run('new', [scenario])]);
    first ??= { old: old!, next: next! };
    runs.push({
      oldStable: same(behaviour(old!), behaviour(first.old)),
      newStable: same(behaviour(next!), behaviour(first.next)),
      differed: differenceOf(old!, next!) !== null,
    });
  }
  return {
    reproduction: { attempts: REPRODUCTIONS, differed: runs.filter((run) => run.differed && run.oldStable && run.newStable).length, runs },
    ...first!,
  };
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

  const proofs: Proof[] = [];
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
      .filter((item) => item.difference && blame(routes, scenarios[item.i]!, item.difference).includes(route.id))
      .sort((a, b) => scenarios[a.i]!.steps.length - scenarios[b.i]!.steps.length);
    if (differing.length === 0 || !controls.old.agreed || !controls.new.agreed) {
      proofs.push({ ...base, ...decideLabel(controls, false, null), controls });
      continue;
    }
    onProgress(`Shrinking a difference on ${route.method} ${route.path}`);
    const original = scenarios[differing[0]!.i]!;
    const { scenario, tried } = await shrink(runner, routes, original, route.id, 60);
    const { reproduction, old, next } = await reproduceScenario(runner, scenario);
    const difference = differenceOf(old, next);
    const step = difference?.steps.find((index) => routeOf(routes, scenario.steps[index]!)?.id === route.id) ?? null;
    const example: ScenarioExample = {
      kind: 'scenario', scenario, step, old: old.steps, new: next.steps, database: difference?.database ?? [], originalSteps: original.steps.length,
    };
    proofs.push({
      ...base,
      ...decideLabel(controls, true, reproduction),
      inputsTried: using.length + tried,
      controls,
      reproduction,
      example,
      test: scenarioTest(config, scenario, step, old.steps),
    });
  }
  const total = Math.round(performance.now() - started);
  for (const proof of proofs) proof.durationMs = Math.round(total / proofs.length);
  return { proofs, hits, failure: null };
}
