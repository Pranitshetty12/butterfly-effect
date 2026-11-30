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

/**
 * How influence arrived at a node.
 * seed: it is the change. up: something it uses changed. down: it was handed a changed argument.
 */
type Mode = 'seed' | 'up' | 'down';

/** A state covers every weaker one: whatever a node can spread after `down` it can also spread after `up`. */
const COVERS: Record<Mode, readonly Mode[]> = { down: ['seed', 'up', 'down'], up: ['seed', 'up'], seed: ['seed'] };

interface Step {
  id: string;
  mode: Mode;
  distance: number;
  edge: GraphEdge | null;
  previous: Step | null;
  source: string;
}

/**
 * Where an edge leads, given how influence arrived. A function that was handed a
 * changed argument can pass it on and store it, but its other callers are not affected.
 */
function follow(edge: GraphEdge, mode: Mode): Mode | null {
  if (edge.kind === 'passes') return mode === 'up' && edge.passthrough ? null : 'down';
  if (mode !== 'down') return 'up';
  return edge.kind === 'writes' ? 'up' : null;
}

function spread(graph: Graph, seeds: readonly string[], blocked: ReadonlySet<string>): Map<string, Step> {
  const outgoing = new Map<string, GraphEdge[]>();
  for (const edge of graph.edges) {
    const list = outgoing.get(edge.from);
    if (list) list.push(edge);
    else outgoing.set(edge.from, [edge]);
  }
  const best = new Map<string, Step>();
  const states = new Map<string, Step>();
  const queue: Step[] = [];
  const enter = (step: Step): void => {
    for (const mode of COVERS[step.mode]) {
      const existing = states.get(`${mode}|${step.id}`);
      if (existing && existing.distance <= step.distance) return;
    }
    states.set(`${step.mode}|${step.id}`, step);
    const known = best.get(step.id);
    if (!known || known.distance > step.distance) best.set(step.id, step);
    queue.push(step);
  };
  for (const id of new Set(seeds)) {
    if (graph.nodes.has(id) && !blocked.has(id)) enter({ id, mode: 'seed', distance: 0, edge: null, previous: null, source: id });
  }
  while (queue.length > 0) {
    let pick = 0;
    for (let i = 1; i < queue.length; i++) if (queue[i]!.distance < queue[pick]!.distance) pick = i;
    const step = queue.splice(pick, 1)[0]!;
    if (states.get(`${step.mode}|${step.id}`) !== step) continue;
    for (const edge of outgoing.get(step.id) ?? []) {
      if (blocked.has(edge.to)) continue;
      const mode = follow(edge, step.mode);
      if (mode) enter({ id: edge.to, mode, distance: step.distance + COST[edge.confidence], edge, previous: step, source: step.source });
    }
  }
  return best;
}

function pathTo(steps: Map<string, Step>, id: string): GraphEdge[] {
  const path: GraphEdge[] = [];
  for (let step = steps.get(id) ?? null; step?.edge; step = step.previous) path.unshift(step.edge);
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
