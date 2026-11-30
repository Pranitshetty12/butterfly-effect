import type { BlindSpot, Change, Confidence, Graph, GraphEdge, GraphNode } from './types.ts';

export type Reach = 'changed' | 'reachable' | 'unknown' | 'none';

export interface Impact {
  id: string;
  reach: Reach;
  distance: number | null;
  /** Edges from the change to this node, in order. */
  path: GraphEdge[];
  source: string | null;
  /** Why the analysis cannot rule this node out. Only set when reach is `unknown`. */
  blindSpot: BlindSpot | null;
}

const COST: Record<Confidence, number> = { certain: 1, likely: 1.5, guess: 3 };

/** Both revisions' graphs as one, so removed code still has dependents. */
export function unionGraph(base: Graph, head: Graph): Graph {
  const nodes = new Map<string, GraphNode>();
  for (const [id, node] of head.nodes) nodes.set(id, { ...node, side: base.nodes.has(id) ? 'both' : 'head' });
  for (const [id, node] of base.nodes) if (!nodes.has(id)) nodes.set(id, { ...node, side: 'base' });
  const edges = new Map<string, GraphEdge>();
  for (const edge of [...head.edges, ...base.edges]) {
    const key = `${edge.from}|${edge.to}|${edge.kind}`;
    const existing = edges.get(key);
    if (!existing) edges.set(key, edge);
    else if (edge.origin === 'observed' && existing.origin === 'inferred') edges.set(key, { ...existing, origin: 'observed' });
  }
  const spots = new Map<string, BlindSpot>();
  for (const spot of [...head.blindSpots, ...base.blindSpots]) spots.set(`${spot.kind}|${spot.owner}|${spot.file}|${spot.detail}`, spot);
  return { nodes, edges: [...edges.values()], blindSpots: [...spots.values()] };
}

interface Step {
  distance: number;
  edge: GraphEdge | null;
  source: string;
}

function spread(graph: Graph, seeds: readonly string[], blocked: ReadonlySet<string>): Map<string, Step> {
  const outgoing = new Map<string, GraphEdge[]>();
  for (const edge of graph.edges) {
    const list = outgoing.get(edge.from);
    if (list) list.push(edge);
    else outgoing.set(edge.from, [edge]);
  }
  const best = new Map<string, Step>();
  const queue: { id: string; step: Step }[] = [];
  for (const id of seeds) {
    if (graph.nodes.has(id) && !blocked.has(id) && !best.has(id)) {
      const step = { distance: 0, edge: null, source: id };
      best.set(id, step);
      queue.push({ id, step });
    }
  }
  while (queue.length > 0) {
    let pick = 0;
    for (let i = 1; i < queue.length; i++) if (queue[i]!.step.distance < queue[pick]!.step.distance) pick = i;
    const { id, step } = queue.splice(pick, 1)[0]!;
    if (best.get(id) !== step) continue;
    for (const edge of outgoing.get(id) ?? []) {
      if (blocked.has(edge.to)) continue;
      const distance = step.distance + COST[edge.confidence];
      const existing = best.get(edge.to);
      if (existing && existing.distance <= distance) continue;
      const next = { distance, edge, source: step.source };
      best.set(edge.to, next);
      queue.push({ id: edge.to, step: next });
    }
  }
  return best;
}

function pathTo(steps: Map<string, Step>, id: string): GraphEdge[] {
  const path: GraphEdge[] = [];
  let step = steps.get(id);
  while (step?.edge) {
    path.unshift(step.edge);
    step = steps.get(step.edge.from);
  }
  return path;
}

/** A change with no graph node of its own whose effect cannot be followed. */
function isUnbounded(change: Change): boolean {
  return change.nodeKind === 'config' && !change.file.endsWith('butterfly.config.json');
}

export interface ImpactResult {
  impacts: Map<string, Impact>;
  blindSpots: BlindSpot[];
}

/**
 * Follows influence outward from the changes.
 *
 * Anything with a known path is `reachable`. Code that calls something we cannot
 * identify might be calling the changed code, so it and everything downstream of
 * it is `unknown` rather than `none`.
 */
export function computeImpact(graph: Graph, changes: readonly Change[], unreadable: readonly string[] = []): ImpactResult {
  const running = changes.filter((change) => !change.typeOnly);
  const seeds = running.map((change) => change.id);
  const known = spread(graph, seeds, new Set());
  const impacts = new Map<string, Impact>();
  const changed = new Set(seeds);
  for (const id of known.keys()) {
    const step = known.get(id)!;
    impacts.set(id, {
      id,
      reach: changed.has(id) ? 'changed' : 'reachable',
      distance: step.distance,
      path: pathTo(known, id),
      source: step.source,
      blindSpot: null,
    });
  }

  const unbounded: BlindSpot[] = running
    .filter(isUnbounded)
    .map((change) => ({ kind: 'unsupported-file', owner: null, file: change.file, line: 1, detail: 'configuration changed, effect not modelled' }));
  for (const path of unreadable) {
    unbounded.push({ kind: 'unsupported-file', owner: null, file: path, line: 1, detail: 'changed file is not supported' });
  }

  if (running.length > 0 || unbounded.length > 0) {
    const reason = new Map<string, BlindSpot>();
    if (unbounded.length > 0) for (const id of graph.nodes.keys()) reason.set(id, unbounded[0]!);
    for (const spot of graph.blindSpots) {
      if (spot.owner) reason.set(spot.owner, spot);
      else for (const node of graph.nodes.values()) if (node.file === spot.file) reason.set(node.id, spot);
    }
    const blocked = new Set(known.keys());
    const hidden = spread(graph, [...reason.keys()], blocked);
    for (const [id, step] of hidden) {
      impacts.set(id, { id, reach: 'unknown', distance: null, path: pathTo(hidden, id), source: step.source, blindSpot: reason.get(step.source)! });
    }
  }
  for (const id of graph.nodes.keys()) {
    if (!impacts.has(id)) impacts.set(id, { id, reach: 'none', distance: null, path: [], source: null, blindSpot: null });
  }
  return { impacts, blindSpots: [...graph.blindSpots, ...unbounded] };
}
