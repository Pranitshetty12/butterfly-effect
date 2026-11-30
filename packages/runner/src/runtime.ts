import { randomBytes } from 'node:crypto';
import { computeImpact } from '@butterfly/analyzer';
import type { Analysis, Comparison, GraphEdge } from '@butterfly/analyzer';
import type { Sandbox, Side } from './sandbox.ts';

export interface TestRun {
  results: { id: string; state: string }[];
  /** Test id to the unit ids it executed. */
  hits: Map<string, Set<string>>;
}

interface RawRun {
  results: { file: string; test: string; state: string }[];
  coverage: { file: string; test: string; hits: string[] }[];
}

const strip = (path: string): string => path.replace(/^file:\/\//, '').replace(/^\/work\//, '');
const testId = (file: string, name: string): string => `test:${strip(file)} > ${name}`;

/** Finds the unit a covered function belongs to by file and name. */
export function unitByName(analysis: Analysis, hit: string): string | null {
  if (analysis.units.has(hit)) return hit;
  const split = hit.lastIndexOf('#');
  const file = hit.slice(0, split);
  const name = hit.slice(split + 1);
  const matches = [...analysis.units.values()].filter((unit) => unit.file === file && unit.kind === 'method' && unit.name.endsWith(`.${name}`));
  return matches.length === 1 ? matches[0]!.id : null;
}

/** Finds the unit a covered source range belongs to. */
export function unitAt(analysis: Analysis, file: string, start: number, end: number): string | null {
  let best: { id: string; size: number } | null = null;
  for (const unit of analysis.units.values()) {
    if (unit.file !== file || unit.kind === 'module') continue;
    for (const root of unit.roots) {
      const a = root.getFullStart();
      const b = root.getEnd();
      if (a <= start && end <= b && (!best || b - a < best.size)) best = { id: unit.id, size: b - a };
    }
  }
  return best?.id ?? null;
}

export async function runTests(sandbox: Sandbox, side: Side, analysis: Analysis, coverage: boolean, databaseUrl: string | null): Promise<TestRun | { error: string }> {
  const nonce = randomBytes(18).toString('base64url');
  await sandbox.exec(side, ['sh', '-c', 'mkdir -p /work/.bf && cp /bf/vitest-run.mjs /bf/vitest-setup.mjs /work/.bf/']);
  const result = await sandbox.exec(side, ['node', '--no-warnings', '/work/.bf/vitest-run.mjs', coverage ? 'coverage' : 'plain'], {
    input: nonce,
    timeoutMs: 240_000,
    env: { TZ: 'UTC', ...(databaseUrl ? { DATABASE_URL: databaseUrl } : {}) },
  });
  const line = result.stdout.split('\n').find((item) => item.startsWith(`${nonce} `));
  if (!line) return { error: (result.stderr || result.stdout).trim().split('\n').slice(-3).join(' ').slice(0, 400) || 'the test run produced no result' };
  const raw = JSON.parse(line.slice(nonce.length + 1)) as RawRun;
  const hits = new Map<string, Set<string>>();
  for (const item of raw.coverage) {
    const id = testId(item.file, item.test);
    const set = hits.get(id) ?? new Set<string>();
    for (const hit of item.hits) {
      const unit = unitByName(analysis, hit);
      if (unit) set.add(unit);
    }
    hits.set(id, set);
  }
  return { results: raw.results.map((item) => ({ id: testId(item.file, item.test), state: item.state })), hits };
}

/** Adds what was seen running to the graph, kept apart from what was inferred. */
export function withObserved(comparison: Comparison, observed: readonly GraphEdge[]): Comparison {
  const keys = new Set(comparison.graph.edges.map((edge) => `${edge.from}|${edge.to}|${edge.kind}`));
  const fresh = observed.filter((edge) => comparison.graph.nodes.has(edge.from) && comparison.graph.nodes.has(edge.to) && !keys.has(`${edge.from}|${edge.to}|${edge.kind}`));
  const graph = { ...comparison.graph, edges: [...comparison.graph.edges, ...fresh] };
  return { ...comparison, graph, impact: computeImpact(graph, comparison.changes, comparison.unreadable) };
}

export function testEdges(run: TestRun, analysis: Analysis): GraphEdge[] {
  const edges: GraphEdge[] = [];
  for (const [test, units] of run.hits) {
    for (const unit of units) {
      const node = analysis.graph.nodes.get(unit);
      if (!node?.file || node.layer === 'test') continue;
      edges.push({ from: unit, to: test, kind: 'executes', file: node.file, line: node.line ?? 1, reason: `${node.name} ran during this test`, confidence: 'certain', origin: 'observed' });
    }
  }
  return edges;
}

export function routeEdges(hits: ReadonlyMap<string, [string, number, number][]>, analysis: Analysis): GraphEdge[] {
  const edges: GraphEdge[] = [];
  const seen = new Set<string>();
  for (const [route, ranges] of hits) {
    for (const [file, start, end] of ranges) {
      const unit = unitAt(analysis, file, start, end);
      if (!unit || unit === route || seen.has(`${unit}|${route}`)) continue;
      seen.add(`${unit}|${route}`);
      const node = analysis.graph.nodes.get(unit);
      if (!node?.file) continue;
      edges.push({ from: unit, to: route, kind: 'executes', file: node.file, line: node.line ?? 1, reason: `${node.name} ran while this route answered`, confidence: 'certain', origin: 'observed' });
    }
  }
  return edges;
}
