import { analyze } from './graph.ts';
import type { Analysis } from './graph.ts';
import { semanticDiff, unreadableChanges } from './diff.ts';
import { resolveCommit } from './git.ts';
import { computeImpact, unionGraph } from './impact.ts';
import type { ImpactResult } from './impact.ts';
import { loadProject } from './project.ts';
import { listTree } from './git.ts';
import type { Change, Graph } from './types.ts';

export * from './types.ts';
export { analyze } from './graph.ts';
export type { Analysis, RouteInfo, Unit } from './graph.ts';
export { semanticDiff } from './diff.ts';
export { git, listTree, readBlobs, resolveCommit, safeGitEnv } from './git.ts';
export { computeImpact, unionGraph } from './impact.ts';
export type { Impact, ImpactResult, Reach } from './impact.ts';
export { DEFAULT_CONFIG, isCode, isSourceFile, isTestFile, loadProject, parseConfig, pathProblem } from './project.ts';
export type { Project } from './project.ts';
export { functionSupport, interestingNumbers } from './signature.ts';
export type { FunctionTarget, Support, TypeShape } from './signature.ts';
export { pathMatches, bestMatches } from './routes.ts';

export interface Comparison {
  baseCommit: string;
  headCommit: string;
  base: Analysis;
  head: Analysis;
  graph: Graph;
  changes: Change[];
  unreadable: string[];
  impact: ImpactResult;
}

/** The whole static half: load both revisions, diff them and follow the influence. */
export async function compareRevisions(repo: string, baseRev: string, headRev: string, prefix = ''): Promise<Comparison> {
  const baseCommit = await resolveCommit(repo, baseRev);
  const headCommit = await resolveCommit(repo, headRev);
  const baseProject = await loadProject(repo, baseCommit, prefix);
  const headProject = await loadProject(repo, headCommit, prefix);
  const base = analyze(baseProject);
  const head = analyze(headProject);
  const changes = semanticDiff(base, head);
  const blobsOf = async (commit: string, skipped: Set<string>): Promise<Map<string, string>> =>
    new Map((await listTree(repo, commit, prefix)).filter((entry) => skipped.has(entry.path)).map((entry) => [entry.path, entry.blob]));
  const unreadable = unreadableChanges(
    await blobsOf(baseCommit, new Set(baseProject.skipped.map((item) => item.path))),
    await blobsOf(headCommit, new Set(headProject.skipped.map((item) => item.path))),
  );
  const graph = unionGraph(base.graph, head.graph);
  const impact = computeImpact(graph, changes, unreadable);
  return { baseCommit, headCommit, base, head, graph, changes, unreadable, impact };
}
