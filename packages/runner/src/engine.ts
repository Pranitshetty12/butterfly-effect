import { compareRevisions, functionSupport, interestingNumbers, listTree, pathProblem, readBlobs } from '@butterfly/analyzer';
import type { Analysis, Comparison, FunctionTarget } from '@butterfly/analyzer';
import { DependencyError, prepareImage } from './dependencies.ts';
import { dockerAvailable } from './docker.ts';
import { proveFunction } from './functions.ts';
import { rankTests, staticReport } from './report.ts';
import type { Proof, Report, ReportNode } from './report.ts';
import { parseRecording, planScenarios } from './requests.ts';
import { Sandbox, removeStaleRuns } from './sandbox.ts';
import { routeEdges, runTests, testEdges, withObserved } from './runtime.ts';
import { ScenarioRunner, proveScenarios } from './scenarios.ts';
import type { TarEntry } from './tar.ts';

export interface AnalyzeRequest {
  repo: string;
  base: string;
  head: string;
  prefix?: string;
  staticOnly?: boolean;
  functionRuns?: number;
  generatedScenarios?: number;
  onProgress?: (stage: string, detail: string) => void;
}

/** Generating the client needs no native engine, so the download it would try is pointed at a no-op. */
const PRISMA_ENV = {
  DATABASE_URL: 'postgresql://localhost/none',
  CHECKPOINT_DISABLE: '1',
  PRISMA_HIDE_UPDATE_MESSAGE: '1',
  PRISMA_SCHEMA_ENGINE_BINARY: '/bin/true',
};

const MAX_FILE = 1_000_000;
const MAX_TOTAL = 48_000_000;
const MAX_FUNCTIONS = 48;

async function sourceFiles(repo: string, commit: string, prefix: string): Promise<TarEntry[]> {
  const entries = (await listTree(repo, commit, prefix)).filter(
    (entry) => /^100(644|755)$/.test(entry.mode) && pathProblem(entry.path) === null && entry.size <= MAX_FILE && !entry.path.split('/').includes('node_modules') && !entry.path.startsWith('.git/'),
  );
  if (entries.reduce((sum, entry) => sum + entry.size, 0) > MAX_TOTAL) throw new Error('The project is too large for the sandbox');
  const blobs = await readBlobs(repo, entries.map((entry) => entry.blob));
  return entries.map((entry) => ({ path: entry.path, data: blobs.get(entry.blob)!, executable: entry.mode === '100755' }));
}

/** Migrations in order. New ones run after the shared data is loaded, so both sides start from the same rows. */
export function databasePlan(base: ReadonlyMap<string, string>, head: ReadonlyMap<string, string>, dir: string, seedPath: string | null) {
  const list = (files: ReadonlyMap<string, string>): string[] => [...files.keys()].filter((path) => path.startsWith(`${dir}/`) && path.endsWith('/migration.sql')).sort();
  const shared = list(base);
  const migrations = shared.map((path) => base.get(path)!);
  const added = list(head).filter((path) => !base.has(path)).map((path) => head.get(path)!);
  const seed = seedPath === null ? null : (base.get(seedPath) ?? null);
  return { old: { migrations, seed, after: [] as string[] }, new: { migrations, seed, after: added } };
}

/** Functions both revisions export with the same inputs, closest to the change first. */
function functionTargets(comparison: Comparison, nodes: readonly ReportNode[]): { targets: FunctionTarget[]; refused: Map<string, string> } {
  const refused = new Map<string, string>();
  const targets: FunctionTarget[] = [];
  const candidates = nodes
    .filter((node) => node.kind === 'function' && node.label === 'POSSIBLE' && node.layer !== 'test')
    .sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0));
  const changedIds = comparison.changes.map((change) => change.id);
  const readsOf = (ids: readonly string[]): string[] =>
    comparison.graph.edges.filter((edge) => edge.kind === 'references' && ids.includes(edge.to) && edge.from !== edge.to).map((edge) => edge.from);
  const nearChange = [...changedIds, ...readsOf(changedIds)];
  for (const node of candidates) {
    const old = functionSupport(comparison.base, node.id);
    const next = functionSupport(comparison.head, node.id);
    if (!old.ok) refused.set(node.id, old.reason);
    else if (!next.ok) refused.set(node.id, next.reason);
    else if (JSON.stringify(old.target.params.map((p) => [p.shape, p.optional])) !== JSON.stringify(next.target.params.map((p) => [p.shape, p.optional]))) refused.set(node.id, 'its inputs changed');
    else if (targets.length >= MAX_FUNCTIONS) refused.set(node.id, 'over the limit of functions per run');
    else {
      const path = node.path.map((index) => comparison.graph.edges[index]!.from);
      const interesting = interestingNumbers([comparison.base, comparison.head], [...nearChange, node.id, ...readsOf([node.id]), ...path]);
      targets.push({ ...old.target, interesting, words: wordsFor(comparison, [...nearChange, node.id, ...readsOf([node.id]), ...path]) });
    }
  }
  return { targets, refused };
}

/** Quoted words and table keys near the change. */
function wordsFor(comparison: Comparison, ids: readonly string[]): string[] {
  const words = new Set<string>();
  for (const analysis of [comparison.base, comparison.head] satisfies Analysis[]) {
    for (const id of ids) {
      const unit = analysis.units.get(id);
      const text = unit?.roots.map((root) => root.getText()).join('\n') ?? '';
      for (const match of text.matchAll(/'([\w -]{1,24})'|"([\w -]{1,24})"/g)) words.add((match[1] ?? match[2])!);
      if (unit?.kind === 'constant') for (const match of text.matchAll(/[{,]\s*(\w{1,24})\s*:/g)) words.add(match[1]!);
    }
  }
  return [...words].slice(0, 24);
}

export function applyProofs(report: Report, proofs: readonly Proof[]): void {
  report.proofs.push(...proofs);
  const byId = new Map(report.nodes.map((node) => [node.id, node]));
  for (const proof of proofs) {
    const node = byId.get(proof.target);
    if (!node) continue;
    node.label = proof.label;
    node.reason = proof.reason;
    node.proof = proof.id;
    if (proof.controls) node.executed = true;
    if (proof.label !== 'PROVEN' || proof.example?.kind !== 'scenario') continue;
    for (const row of proof.example.database) {
      const mark = (id: string, what: string): void => {
        const data = byId.get(id);
        if (data && data.label !== 'PROVEN') Object.assign(data, { label: 'PROVEN', reason: `Stored ${what} differ after ${proof.example!.kind === 'scenario' ? 'the same requests' : 'the call'}.`, proof: proof.id, executed: true });
      };
      mark(`table:${row.table}`, 'rows');
      if (row.kind === 'changed') for (const column of row.columns) mark(`column:${row.table}.${column}`, 'values');
    }
  }
}

export async function analyzeChange(request: AnalyzeRequest): Promise<Report> {
  const progress = request.onProgress ?? (() => {});
  const timings: Report['timings'] = [];
  const timed = async <T>(stage: string, work: () => Promise<T>): Promise<T> => {
    const start = performance.now();
    try {
      return await work();
    } finally {
      timings.push({ stage, ms: Math.round(performance.now() - start) });
    }
  };
  progress('static', 'Comparing the two revisions');
  let comparison = await timed('static', () => compareRevisions(request.repo, request.base, request.head, request.prefix ?? ''));
  const revs = { base: request.base, head: request.head };
  let report = staticReport(comparison, revs);
  report.timings = timings;
  if (request.staticOnly) return report;
  report.mode = 'full';
  const running = comparison.changes.filter((change) => !change.typeOnly);
  if (running.length === 0) {
    report.sandbox.detail = 'Nothing that runs has changed, so nothing was executed';
    report.runtime.detail = 'Nothing to observe';
    return report;
  }
  if (!(await dockerAvailable())) {
    report.sandbox = { status: 'failed', detail: 'Docker is not available' };
    failExecution(report, 'Docker is not available');
    return report;
  }
  await removeStaleRuns();
  const sandbox = new Sandbox();
  try {
    progress('prepare', 'Installing locked dependencies with scripts off');
    const prefix = request.prefix ?? '';
    const [oldImage, newImage, oldFiles, newFiles] = await timed('dependencies', async () => [
      await prepareImage(comparison.base.project.files),
      await prepareImage(comparison.head.project.files),
      await sourceFiles(request.repo, comparison.baseCommit, prefix),
      await sourceFiles(request.repo, comparison.headCommit, prefix),
    ] as const);
    progress('prepare', 'Starting two isolated containers');
    await timed('containers', () => sandbox.start({ old: { image: oldImage, files: oldFiles }, new: { image: newImage, files: newFiles } }));
    const channels = { old: sandbox.channel('old'), new: sandbox.channel('new') };
    await Promise.all([channels.old.ready, channels.new.ready]);
    const database = await timed('database', () => prepareDatabase(sandbox, comparison, (text) => progress('database', text)));

    progress('runtime', 'Running the existing tests on both versions');
    await timed('runtime', async () => {
      const observed = await observeTests(sandbox, comparison, database === null);
      if (observed.edges.length > 0) {
        comparison = withObserved(comparison, observed.edges);
        report = staticReport(comparison, revs);
        report.mode = 'full';
        report.timings = timings;
      }
      report.suite = observed.suite;
      report.runtime = observed.runtime;
      const changed = new Set(comparison.changes.map((change) => change.id));
      const ran = new Set(observed.edges.filter((edge) => changed.has(edge.from)).map((edge) => edge.to));
      // A changed constant never runs by itself, so the functions that read it stand in for it.
      for (const edge of comparison.graph.edges) {
        if (!changed.has(edge.from) || edge.kind !== 'references') continue;
        for (const seen of observed.edges) if (seen.from === edge.to) ran.add(seen.to);
      }
      const sizes = new Map<string, number>();
      for (const edge of observed.edges) if (ran.has(edge.to)) sizes.set(edge.to, (sizes.get(edge.to) ?? 0) + 1);
      report.tests = rankTests(report.nodes.filter((node) => node.kind === 'test'), sizes);
    });
    report.sandbox = { status: 'used', detail: 'Both versions ran in separate containers without internet' };

    const { targets, refused } = functionTargets(comparison, report.nodes);
    const proofs: Proof[] = [];
    await timed('functions', async () => {
      for (const [i, target] of targets.entries()) {
        progress('functions', `Testing ${target.exportName} (${i + 1} of ${targets.length})`);
        proofs.push(await proveFunction(channels, target, request.functionRuns));
      }
    });
    applyProofs(report, proofs);

    const config = comparison.base.project.config;
    const impacted = new Set(report.nodes.filter((node) => node.kind === 'route' && node.label !== 'NO KNOWN PATH').map((node) => node.id));
    if (impacted.size > 0) {
      await timed('api', async () => {
        const failure = database ?? (await proveApi(sandbox, channels, comparison, report, impacted, request, (text) => progress('api', text)));
        if (failure) markUnknown(report, (node) => impacted.has(node.id), failure);
      });
    } else if (!config.app) {
      report.sandbox.detail += '. No app is configured, so no requests were replayed';
    }
    for (const [id, reason] of refused) {
      const node = report.nodes.find((item) => item.id === id)!;
      if (node.executed || node.label !== 'POSSIBLE') continue;
      if (node.layer === 'ui') {
        node.reason = 'The change can reach this. UI code is followed but not executed.';
        continue;
      }
      node.reason = `The change can reach this. It was not called directly: ${reason}.`;
      node.label = 'UNKNOWN';
    }
  } catch (error) {
    const detail = error instanceof DependencyError ? error.message : `The sandbox failed: ${(error as Error).message}`;
    report.sandbox = { status: 'failed', detail };
    failExecution(report, detail);
  } finally {
    await timed('cleanup', () => sandbox.close());
  }
  return report;
}

/** Generates the database client and both templates. Returns why it could not, or null. */
async function prepareDatabase(sandbox: Sandbox, comparison: Comparison, progress: (text: string) => void): Promise<string | null> {
  const { project } = comparison.base;
  const { config } = project;
  if (!config.prisma) return 'No database is configured, so requests could not be replayed.';
  progress('Generating the database client');
  for (const side of ['old', 'new'] as const) {
    const generated = await sandbox.exec(side, ['node', 'node_modules/prisma/build/index.js', 'generate'], { env: PRISMA_ENV });
    if (generated.code !== 0) {
      const detail = (generated.stderr || generated.stdout).replace(/\u001b\[[\d;]*m/g, '').trim().split('\n').slice(-4).join(' ');
      return `The database client could not be generated on the ${side} side: ${detail.slice(0, 500)}`;
    }
  }
  const plan = databasePlan(project.files, comparison.head.project.files, config.prisma.migrations, config.prisma.seed);
  if (plan.old.migrations.length === 0) return 'There are no committed SQL migrations.';
  progress('Building identical databases');
  try {
    await sandbox.startDatabase(plan);
    return null;
  } catch (error) {
    return `The database could not be prepared: ${(error as Error).message.split('\n')[0]}`;
  }
}

async function observeTests(sandbox: Sandbox, comparison: Comparison, hasDatabase: boolean) {
  const skipped = (status: 'skipped' | 'failed', detail: string) => ({ edges: [], suite: null, runtime: { status, detail, observedEdges: 0 } });
  if (!/"vitest"\s*:/.test(comparison.base.project.files.get('package.json') ?? '')) return skipped('skipped', 'The project does not use Vitest');
  const url = async (side: 'old' | 'new'): Promise<string | null> => {
    if (!hasDatabase) return null;
    await sandbox.createDatabases(side, [`${side}_tests`]);
    return sandbox.url(side, `${side}_tests`);
  };
  const old = await runTests(sandbox, 'old', comparison.base, true, await url('old'));
  const next = await runTests(sandbox, 'new', comparison.head, false, await url('new'));
  if (hasDatabase) await sandbox.drop(['old_tests', 'new_tests']);
  if ('error' in old) return skipped('failed', `The tests could not run on the old version: ${old.error}`);
  const edges = testEdges(old, comparison.base);
  const failed = (run: typeof old): string[] => run.results.filter((item) => item.state === 'failed').map((item) => item.id);
  const oldFailed = failed(old);
  const suite = 'error' in next ? null : { total: next.results.length, oldFailed, newlyFailed: failed(next).filter((id) => !oldFailed.includes(id)) };
  return {
    edges,
    suite,
    runtime: { status: 'observed' as const, detail: `${old.results.length} tests ran with per-test coverage`, observedEdges: edges.length },
  };
}

async function proveApi(
  sandbox: Sandbox,
  channels: ConstructorParameters<typeof ScenarioRunner>[1],
  comparison: Comparison,
  report: Report,
  impacted: ReadonlySet<string>,
  request: AnalyzeRequest,
  progress: (text: string) => void,
): Promise<string | null> {
  const { project } = comparison.base;
  const { config } = project;
  if (!config.app) return 'No app is configured, so requests could not be replayed.';
  const recorded = config.recordings.flatMap((path) => parseRecording(project.files.get(path) ?? ''));
  const interesting = interestingNumbers([comparison.base, comparison.head], comparison.changes.map((change) => change.id));
  const scenarios = planScenarios(comparison.head.routes, recorded, impacted, interesting, request.generatedScenarios);
  const runner = new ScenarioRunner(sandbox, channels, config);
  const result = await proveScenarios(runner, config, comparison.head.routes, impacted, scenarios, progress);
  if (result.failure) return result.failure;
  applyProofs(report, result.proofs);
  noteExecuted(report, routeEdges(result.hits, comparison.head));
  return null;
}

/** Code that ran while requests were compared has been looked at, even if it cannot be called alone. */
function noteExecuted(report: Report, edges: ReturnType<typeof routeEdges>): void {
  const nodes = new Map(report.nodes.map((node) => [node.id, node]));
  const known = new Set(report.edges.map((edge) => `${edge.from}|${edge.to}|${edge.kind}`));
  const routes = new Map<string, Set<string>>();
  for (const edge of edges) {
    if (!nodes.has(edge.from) || !nodes.has(edge.to)) continue;
    if (!known.has(`${edge.from}|${edge.to}|${edge.kind}`)) report.edges.push(edge);
    routes.set(edge.from, (routes.get(edge.from) ?? new Set()).add(edge.to));
    report.runtime.observedEdges++;
  }
  for (const [id, seen] of routes) {
    const node = nodes.get(id)!;
    if (node.executed) continue;
    node.executed = true;
    if (node.label !== 'POSSIBLE') continue;
    const proven = [...seen].some((route) => nodes.get(route)?.label === 'PROVEN');
    node.reason = proven
      ? 'It ran inside a route whose behavior was proven to change. It was not isolated on its own.'
      : `It ran while ${seen.size} route${seen.size === 1 ? '' : 's'} answered, and no difference was found there.`;
  }
}

function markUnknown(report: Report, match: (node: ReportNode) => boolean, reason: string): void {
  for (const node of report.nodes) {
    if (match(node) && node.label === 'POSSIBLE') Object.assign(node, { label: 'UNKNOWN', reason: `The change can reach this, but it could not be executed. ${reason}` });
  }
}

/** When nothing could run, reachable code that should have been executed is UNKNOWN. */
function failExecution(report: Report, detail: string): void {
  markUnknown(report, (node) => ['function', 'method', 'route', 'hook'].includes(node.kind) && !node.executed && node.layer !== 'test', detail);
}
