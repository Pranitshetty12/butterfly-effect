import type { Layer } from '../lib/labels.ts';

export interface LayoutNode {
  id: string;
  layer: Layer;
  changed: boolean;
}

export interface LayoutEdge {
  from: string;
  to: string;
}

export interface Placed {
  x: number;
  y: number;
  ring: number;
  angle: number;
}

export interface Ring {
  layer: Layer | 'change';
  inner: number;
  outer: number;
}

export interface Layout {
  places: Map<string, Placed>;
  rings: Ring[];
  radius: number;
}

const ORDER: Layer[] = ['code', 'service', 'data', 'api', 'ui', 'feature', 'test'];
const SPACING = 28;
const ROW = 22;
const GAP = 46;
const CENTER = 62;
/** Arc kept free at the top of every ring for its name, in chart units. */
const NAME_ARC = 96;
const TOP = -Math.PI / 2;

/** A steady pseudo-random angle, so an unconnected node always lands in the same place. */
function hashAngle(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return ((h >>> 0) / 4294967296) * Math.PI * 2;
}

function circularMean(angles: readonly number[]): number {
  let x = 0;
  let y = 0;
  for (const angle of angles) {
    x += Math.cos(angle);
    y += Math.sin(angle);
  }
  return Math.atan2(y, x);
}

/**
 * Concentric rings, one per layer. Each node sits near the average direction of
 * the nodes it influences, then the ring is spread out evenly in that order.
 */
export function layoutRings(nodes: readonly LayoutNode[], edges: readonly LayoutEdge[]): Layout {
  const ringOf = new Map<string, number>();
  for (const node of nodes) ringOf.set(node.id, node.changed ? 0 : ORDER.indexOf(node.layer) + 1);
  const neighbours = new Map<string, string[]>();
  const push = (a: string, b: string): void => {
    const list = neighbours.get(a);
    if (list) list.push(b);
    else neighbours.set(a, [b]);
  };
  for (const edge of edges) {
    if (!ringOf.has(edge.from) || !ringOf.has(edge.to)) continue;
    push(edge.from, edge.to);
    push(edge.to, edge.from);
  }
  const angles = new Map<string, number>();
  const groups: string[][] = Array.from({ length: ORDER.length + 1 }, () => []);
  for (const node of nodes) groups[ringOf.get(node.id)!]!.push(node.id);
  for (const group of groups) group.sort();
  for (const node of nodes) angles.set(node.id, hashAngle(node.id));
  groups[6]!.forEach((id, i, list) => angles.set(id, (i / list.length) * Math.PI * 2 - Math.PI / 2));

  const settle = (group: string[], prefer: (ring: number) => boolean): void => {
    const wanted = group.map((id) => {
      const near = (neighbours.get(id) ?? []).filter((other) => prefer(ringOf.get(other)!));
      return { id, angle: near.length > 0 ? circularMean(near.map((other) => angles.get(other)!)) : angles.get(id)! };
    });
    wanted.sort((a, b) => a.angle - b.angle || (a.id < b.id ? -1 : 1));
    const n = wanted.length;
    if (n === 0) return;
    // Rotate the even spacing so that it sits as close as possible to what was wanted.
    const offset = circularMean(wanted.map((item, i) => item.angle - (i / n) * Math.PI * 2));
    wanted.forEach((item, i) => angles.set(item.id, (i / n) * Math.PI * 2 + offset));
  };
  for (let ring = 5; ring >= 1; ring--) settle(groups[ring]!, (other) => other > ring);
  for (let ring = 2; ring <= 5; ring++) settle(groups[ring]!, (other) => other !== ring);
  for (let ring = 5; ring >= 1; ring--) settle(groups[ring]!, (other) => other !== ring && other > 0);
  settle(groups[7]!, () => true);

  const places = new Map<string, Placed>();
  const rings: Ring[] = [];
  const center = groups[0]!;
  center.forEach((id, i) => {
    const r = center.length === 1 ? 0 : Math.min(CENTER - 18, 12 + center.length * 4);
    const angle = (i / Math.max(1, center.length)) * Math.PI * 2 - Math.PI / 2;
    places.set(id, { x: Math.cos(angle) * r, y: Math.sin(angle) * r, ring: 0, angle });
  });
  rings.push({ layer: 'change', inner: 0, outer: CENTER });
  let edge = CENTER;
  for (let ring = 1; ring < groups.length; ring++) {
    const group = groups[ring]!;
    if (group.length === 0) continue;
    const inner = edge + GAP;
    let rows = 1;
    while (rows < 60) {
      let room = 0;
      for (let row = 0; row < rows; row++) room += Math.floor((Math.PI * 2 * (inner + row * ROW)) / SPACING);
      if (room >= group.length) break;
      rows++;
    }
    const sorted = [...group].sort((a, b) => angles.get(a)! - angles.get(b)!);
    // Whole rows only, so the first and last node never meet at the seam.
    const slots = Math.ceil(sorted.length / rows) * rows;
    const start = angles.get(sorted[0]!)!;
    const gap = NAME_ARC / (inner + (rows - 1) * ROW);
    sorted.forEach((id, i) => {
      const r = inner + (i % rows) * ROW;
      const turn = (start + (i / slots) * Math.PI * 2 - TOP) % (Math.PI * 2);
      const share = (turn < 0 ? turn + Math.PI * 2 : turn) / (Math.PI * 2);
      const angle = TOP + gap / 2 + share * (Math.PI * 2 - gap);
      angles.set(id, angle);
      places.set(id, { x: Math.cos(angle) * r, y: Math.sin(angle) * r, ring, angle });
    });
    const outer = inner + (rows - 1) * ROW;
    rings.push({ layer: ORDER[ring - 1]!, inner, outer });
    edge = outer;
  }
  return { places, rings, radius: edge + GAP };
}

/** Neighbour lookup for hit testing. */
export class Grid {
  readonly #cells = new Map<string, number[]>();
  readonly #size = 64;
  readonly #points: readonly { x: number; y: number }[];

  constructor(points: readonly { x: number; y: number }[]) {
    this.#points = points;
    points.forEach((point, i) => {
      const key = this.#key(point.x, point.y);
      const cell = this.#cells.get(key);
      if (cell) cell.push(i);
      else this.#cells.set(key, [i]);
    });
  }

  #key(x: number, y: number): string {
    return `${Math.floor(x / this.#size)},${Math.floor(y / this.#size)}`;
  }

  nearest(x: number, y: number, reach: number, accept: (index: number) => boolean): number {
    let best = -1;
    let bestDistance = reach * reach;
    const span = Math.ceil(reach / this.#size);
    for (let dx = -span; dx <= span; dx++) {
      for (let dy = -span; dy <= span; dy++) {
        for (const i of this.#cells.get(this.#key(x + dx * this.#size, y + dy * this.#size)) ?? []) {
          const point = this.#points[i]!;
          const distance = (point.x - x) ** 2 + (point.y - y) ** 2;
          if (distance < bestDistance && accept(i)) {
            best = i;
            bestDistance = distance;
          }
        }
      }
    }
    return best;
  }
}
