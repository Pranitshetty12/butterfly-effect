import fc from 'fast-check';
import { expect, test } from 'vitest';
import { Grid, layoutRings } from '../src/map/layout.ts';
import type { LayoutNode } from '../src/map/layout.ts';

const layers = ['code', 'service', 'data', 'api', 'ui', 'feature', 'test'] as const;
const graph = fc.array(fc.record({ layer: fc.constantFrom(...layers), changed: fc.boolean() }), { minLength: 1, maxLength: 300 }).chain((items) => {
  const nodes: LayoutNode[] = items.map((item, i) => ({ id: `n${i}`, ...item }));
  const id = fc.constantFrom(...nodes.map((node) => node.id));
  return fc.record({ nodes: fc.constant(nodes), edges: fc.array(fc.record({ from: id, to: id }), { maxLength: 400 }) });
});

test('places every node at a finite point inside the chart', () => {
  fc.assert(
    fc.property(graph, ({ nodes, edges }) => {
      const { places, radius } = layoutRings(nodes, edges);
      return nodes.every((node) => {
        const place = places.get(node.id)!;
        return Number.isFinite(place.x) && Number.isFinite(place.y) && Math.hypot(place.x, place.y) <= radius;
      });
    }),
    { numRuns: 40 },
  );
});

test('is the same every time', () => {
  fc.assert(fc.property(graph, ({ nodes, edges }) => JSON.stringify([...layoutRings(nodes, edges).places]) === JSON.stringify([...layoutRings(nodes, edges).places])), { numRuns: 15 });
});

test('rings never overlap and layers stay in order', () => {
  const nodes = layers.flatMap((layer) => Array.from({ length: 80 }, (_, i) => ({ id: `${layer}${i}`, layer, changed: false })));
  const { rings, places } = layoutRings(nodes, []);
  for (let i = 1; i < rings.length; i++) expect(rings[i]!.inner).toBeGreaterThan(rings[i - 1]!.outer);
  const radius = (id: string) => Math.hypot(places.get(id)!.x, places.get(id)!.y);
  expect(radius('feature0')).toBeGreaterThan(radius('code0'));
});

test('nodes keep their distance', () => {
  const nodes = Array.from({ length: 200 }, (_, i) => ({ id: `n${i}`, layer: 'code' as const, changed: false }));
  const points = [...layoutRings(nodes, []).places.values()];
  for (const [i, a] of points.entries()) for (const b of points.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(14);
});

test('the grid finds the nearest accepted point', () => {
  const points = fc.array(fc.record({ x: fc.integer({ min: -300, max: 300 }), y: fc.integer({ min: -300, max: 300 }) }), { minLength: 1, maxLength: 60 });
  fc.assert(
    fc.property(points, fc.integer({ min: -300, max: 300 }), fc.integer({ min: -300, max: 300 }), (list, x, y) => {
      const found = new Grid(list).nearest(x, y, 80, () => true);
      const distances = list.map((point) => Math.hypot(point.x - x, point.y - y));
      const best = Math.min(...distances);
      return best >= 80 ? found === -1 : distances[found] === best;
    }),
  );
});
