import { computeImpact } from '@butterfly/analyzer';
import type { Comparison, EdgeKind } from '@butterfly/analyzer';

const SYMBOL_EDGES = new Set<EdgeKind>(['calls', 'references', 'renders', 'extends', 'dispatches']);

/** Every unit in a changed file or in a file that imports one, directly or not. */
export function fileImports(comparison: Comparison): string[] {
  const { files } = comparison.head.project;
  const importers = new Map<string, string[]>();
  for (const [file, text] of files) {
    if (!/\.tsx?$/.test(file)) continue;
    for (const match of text.matchAll(/from\s+['"](\.[^'"]+)['"]/g)) {
      const parts = `${file.slice(0, file.lastIndexOf('/'))}/${match[1]}`.split('/');
      const path: string[] = [];
      for (const part of parts) {
        if (part === '..') path.pop();
        else if (part !== '.') path.push(part);
      }
      const target = path.join('/');
      importers.set(target, [...(importers.get(target) ?? []), file]);
    }
  }
  const reached = new Set(comparison.changes.map((change) => change.file));
  const queue = [...reached];
  while (queue.length > 0) {
    for (const next of importers.get(queue.pop()!) ?? []) {
      if (!reached.has(next)) {
        reached.add(next);
        queue.push(next);
      }
    }
  }
  return [...comparison.graph.nodes.values()].filter((node) => node.file && reached.has(node.file)).map((node) => node.id);
}

/** Calls and references between symbols only: no data, no arguments, no requests. */
export function symbolsOnly(comparison: Comparison): string[] {
  const graph = { ...comparison.graph, edges: comparison.graph.edges.filter((edge) => SYMBOL_EDGES.has(edge.kind)), blindSpots: [] };
  return reachable(computeImpact(graph, comparison.changes).impacts);
}

export function fullStatic(comparison: Comparison): string[] {
  return reachable(comparison.impact.impacts);
}

function reachable(impacts: ReadonlyMap<string, { id: string; reach: string }>): string[] {
  return [...impacts.values()].filter((item) => item.reach !== 'none').map((item) => item.id);
}
