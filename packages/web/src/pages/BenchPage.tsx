import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import type { Label, Layer } from '../lib/labels.ts';
import { MapView } from '../map/MapView.tsx';
import type { MapHandle } from '../map/MapView.tsx';
import type { MapEdge, MapNode } from '../map/ripple-map.ts';

const LAYERS: Layer[] = ['code', 'code', 'code', 'service', 'service', 'data', 'api', 'ui', 'ui', 'feature'];
const LABELS: Label[] = ['PROVEN', 'POSSIBLE', 'POSSIBLE', 'POSSIBLE', 'UNKNOWN', 'NO KNOWN PATH', 'NO KNOWN PATH', 'NO KNOWN PATH'];

/** A made-up graph, used only to measure drawing speed. */
function synthetic(count: number): { nodes: MapNode[]; edges: MapEdge[] } {
  const nodes = Array.from({ length: count }, (_, i): MapNode => {
    const layer = i === 0 ? 'code' : LAYERS[i % LAYERS.length]!;
    return { id: `n${i}`, name: `part ${i}`, kind: layer === 'feature' ? 'feature' : layer === 'api' ? 'route' : 'function', layer, label: LABELS[(i * 7) % LABELS.length]!, distance: 1, path: [], changed: i === 0 };
  });
  const edges: MapEdge[] = [];
  for (let i = 1; i < count; i++) {
    for (let k = 0; k < 2; k++) edges.push({ from: `n${(i * 31 + k * 17) % i}`, to: `n${i}`, kind: 'calls', origin: 'inferred', confidence: 'certain' });
  }
  return { nodes, edges };
}

export function BenchPage() {
  const [params] = useSearchParams();
  const count = Math.min(10_000, Math.max(10, Number(params.get('n') ?? 2000)));
  const data = useMemo(() => synthetic(count), [count]);
  const map = useRef<MapHandle>(null);
  const [result, setResult] = useState('');

  useEffect(() => {
    let frame = 0;
    const gaps: number[] = [];
    let last = 0;
    const begin = performance.now() + 1500;
    const step = (now: number): void => {
      frame = requestAnimationFrame(step);
      if (now < begin) return;
      if (last > 0) gaps.push(now - last);
      last = now;
      map.current?.zoom(Math.sin((now - begin) / 700) > 0 ? 1.025 : 1 / 1.025);
      if (now - begin > 5000) {
        cancelAnimationFrame(frame);
        gaps.sort((a, b) => a - b);
        const work = [...(map.current?.frameTimes() ?? [])].sort((a, b) => a - b);
        const at = (list: number[], q: number): number => Math.round((list[Math.floor(list.length * q)] ?? 0) * 100) / 100;
        setResult(JSON.stringify({ nodes: count, edges: data.edges.length, frames: gaps.length, frameMedianMs: at(gaps, 0.5), frameP95Ms: at(gaps, 0.95), workMedianMs: at(work, 0.5), workP95Ms: at(work, 0.95) }));
      }
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [count, data]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <p className="px-4 py-2 text-sm sm:px-6">
        Made-up graph of {count} parts, used only to measure drawing speed. <code id="bench-result">{result || 'measuring'}</code>
      </p>
      <div className="relative min-h-[70dvh] flex-1">
        <MapView ref={map} nodes={data.nodes} edges={data.edges} selected={null} progress={1} onSelect={() => {}} minimap summary={`A made-up graph of ${count} parts.`} />
      </div>
    </div>
  );
}
