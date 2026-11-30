import { analyze, computeImpact, semanticDiff, unionGraph } from '../src/index.ts';
import type { Analysis, Change, Impact, Project } from '../src/index.ts';
import { parseConfig } from '../src/project.ts';

export function project(files: Record<string, string>): Project {
  const map = new Map(Object.entries(files));
  return {
    commit: '0'.repeat(40),
    files: map,
    blobs: new Map([...map].map(([path, text]) => [path, text])),
    skipped: [],
    config: parseConfig(map.get('butterfly.config.json')),
  };
}

export function graphOf(files: Record<string, string>): Analysis {
  return analyze(project(files));
}

export function edge(analysis: Analysis, from: string, to: string) {
  return analysis.graph.edges.find((item) => item.from === from && item.to === to);
}

export function compare(base: Record<string, string>, head: Record<string, string>): { changes: Change[]; impacts: Map<string, Impact> } {
  const a = graphOf(base);
  const b = graphOf(head);
  const changes = semanticDiff(a, b);
  return { changes, impacts: computeImpact(unionGraph(a.graph, b.graph), changes).impacts };
}

export function diffOf(before: string, after: string): Change[] {
  return compare({ 'src/a.ts': before }, { 'src/a.ts': after }).changes;
}
