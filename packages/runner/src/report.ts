import { isTestFile } from '@butterfly/analyzer';
import type { BlindSpot, Change, Comparison, GraphEdge, GraphNode } from '@butterfly/analyzer';

export type Label = 'PROVEN' | 'POSSIBLE' | 'UNSTABLE' | 'UNKNOWN' | 'NO KNOWN PATH';

export interface Outcome {
  /** `value` for a normal result, `threw` for an exception, `timeout` when it never finished. */
  status: 'value' | 'threw' | 'timeout';
  /** Encoded with the runner's codec. */
  value: unknown;
}

export interface StepResult {
  status: number;
  body: unknown;
  error: string | null;
}

export interface ScenarioStep {
  method: string;
  url: string;
  body?: unknown;
}

export interface Scenario {
  name: string;
  origin: 'recorded' | 'generated' | 'shrunk';
  clock: string;
  steps: ScenarioStep[];
}

export interface RowChange {
  table: string;
  kind: 'added' | 'removed' | 'changed';
  key: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  columns: string[];
}

export interface Control {
  runs: number;
  agreed: boolean;
  /** What the two identical runs disagreed about. */
  detail: string | null;
}

export interface Reproduction {
  attempts: number;
  differed: number;
  /** One entry per attempt: did OLD match its first run, did NEW match its first run, did they differ. */
  runs: { oldStable: boolean; newStable: boolean; differed: boolean }[];
}

export interface FunctionExample {
  kind: 'function';
  args: unknown[];
  argsText: string;
  old: Outcome;
  new: Outcome;
  shrinks: number;
  firstArgsText: string;
}

export interface ScenarioExample {
  kind: 'scenario';
  scenario: Scenario;
  /** Index of the step whose response differs, or null when only stored data differs. */
  step: number | null;
  old: StepResult[];
  new: StepResult[];
  database: RowChange[];
  originalSteps: number;
}

export interface Proof {
  id: string;
  target: string;
  kind: 'function' | 'route';
  label: Label;
  reason: string;
  inputsTried: number;
  controls: { old: Control; new: Control } | null;
  reproduction: Reproduction | null;
  example: FunctionExample | ScenarioExample | null;
  /** A copyable failing test. */
  test: string | null;
  durationMs: number;
}

export interface ReportNode extends GraphNode {
  label: Label;
  reason: string;
  distance: number | null;
  /** Indexes into `edges`, from the change to this node. */
  path: number[];
  source: string | null;
  proof: string | null;
  executed: boolean;
}

export interface RankedTest {
  id: string;
  name: string;
  file: string;
  score: number;
  reason: string;
  observed: boolean;
}

export interface SuiteResult {
  total: number;
  oldFailed: string[];
  /** Tests that pass on the old code and fail on the new code. */
  newlyFailed: string[];
}

export interface StageTiming {
  stage: string;
  ms: number;
}

export interface Report {
  version: 1;
  project: string;
  base: { rev: string; commit: string };
  head: { rev: string; commit: string };
  createdAt: string;
  mode: 'static' | 'full';
  changes: Change[];
  nodes: ReportNode[];
  edges: GraphEdge[];
  blindSpots: BlindSpot[];
  proofs: Proof[];
  tests: RankedTest[];
  testCount: number;
  /** The project's own full test run on both versions, when it could be executed. */
  suite: SuiteResult | null;
  runtime: { status: 'observed' | 'skipped' | 'failed'; detail: string; observedEdges: number };
  sandbox: { status: 'used' | 'skipped' | 'failed'; detail: string };
  sources: Record<string, { base: string | null; head: string | null }>;
  timings: StageTiming[];
}

const REASONS: Record<'changed' | 'reachable' | 'unknown' | 'none', string> = {
  changed: 'This is the change itself. No difference has been demonstrated.',
  reachable: 'The change can reach this. No difference has been demonstrated.',
  unknown: 'The analysis cannot see far enough to say.',
  none: 'This analysis found no path from the change to here. That is not a guarantee.',
};

/** Turns the static comparison into a report. Proofs may raise labels afterwards. */
export function staticReport(comparison: Comparison, revs: { base: string; head: string }): Report {
  const { graph, impact, head, base } = comparison;
  const edgeIndex = new Map(graph.edges.map((edge, i) => [edge, i]));
  const nodes: ReportNode[] = [...graph.nodes.values()].map((node) => {
    const item = impact.impacts.get(node.id)!;
    const label: Label = item.reach === 'none' ? 'NO KNOWN PATH' : item.reach === 'unknown' ? 'UNKNOWN' : 'POSSIBLE';
    const reason = item.blindSpot ? `${REASONS.unknown} ${item.blindSpot.detail} (${item.blindSpot.file}).` : REASONS[item.reach];
    return {
      ...node,
      label,
      reason,
      distance: item.distance,
      path: item.path.map((edge) => edgeIndex.get(edge)!),
      source: item.source,
      proof: null,
      executed: false,
    };
  });
  const touched = new Set(comparison.changes.map((change) => change.file));
  for (const node of nodes) {
    if (node.file && node.label !== 'NO KNOWN PATH' && !isTestFile(head.project, node.file)) touched.add(node.file);
  }
  const sources: Report['sources'] = {};
  for (const file of [...touched].sort()) {
    const before = base.project.files.get(file) ?? null;
    const after = head.project.files.get(file) ?? null;
    if (file.endsWith('.json') && (before ?? after ?? '').length > 20_000) continue;
    if (before !== null || after !== null) sources[file] = { base: before, head: after };
  }
  const tests = nodes.filter((node) => node.kind === 'test');
  return {
    version: 1,
    project: head.project.config.name,
    base: { rev: revs.base, commit: comparison.baseCommit },
    head: { rev: revs.head, commit: comparison.headCommit },
    createdAt: new Date().toISOString(),
    mode: 'static',
    changes: comparison.changes,
    nodes,
    edges: graph.edges,
    blindSpots: impact.blindSpots,
    proofs: [],
    tests: rankTests(tests),
    testCount: tests.length,
    suite: null,
    runtime: { status: 'skipped', detail: 'Static analysis only', observedEdges: 0 },
    sandbox: { status: 'skipped', detail: 'Static analysis only' },
    sources,
    timings: [],
  };
}

/** `observed` maps tests that executed the change to how many functions they executed in all. */
export function rankTests(tests: readonly ReportNode[], observed: ReadonlyMap<string, number> = new Map()): RankedTest[] {
  return tests
    .filter((test) => test.label !== 'NO KNOWN PATH' || observed.has(test.id))
    .map((test) => {
      const ran = observed.has(test.id);
      // A test that runs little besides the change says more about it.
      const focus = ran ? 40 / Math.max(1, observed.get(test.id)!) : 0;
      const score = (ran ? 100 : 0) + focus + (test.label === 'UNKNOWN' ? 5 : 50 / (1 + (test.distance ?? 10)));
      const reason = ran
        ? 'It executed the changed code when it last ran.'
        : test.label === 'UNKNOWN'
          ? 'It cannot be ruled out.'
          : `It reaches the change in ${test.path.length} step${test.path.length === 1 ? '' : 's'}.`;
      return { id: test.id, name: test.name, file: test.file ?? '', score: Math.round(score * 10) / 10, reason, observed: ran };
    })
    .sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1));
}

export function countLabels(report: Report): Record<Label, number> {
  const counts: Record<Label, number> = { PROVEN: 0, POSSIBLE: 0, UNSTABLE: 0, UNKNOWN: 0, 'NO KNOWN PATH': 0 };
  for (const node of report.nodes) if (node.layer !== 'test') counts[node.label]++;
  return counts;
}
