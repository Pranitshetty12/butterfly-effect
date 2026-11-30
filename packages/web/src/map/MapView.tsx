import { useEffect, useImperativeHandle, useRef, useState } from 'react';
import type { Ref } from 'react';
import { useReducedMotion } from '../lib/hooks.ts';
import { RINGS } from '../lib/labels.ts';
import type { Ripple } from '../lib/ripple.ts';
import { Minimap } from './Minimap.tsx';
import { RippleMap } from './ripple-map.ts';
import type { Camera, LabelSpot, MapEdge, MapNode } from './ripple-map.ts';

export interface MapHandle {
  fit: () => void;
  zoom: (factor: number) => void;
  focus: (id: string) => void;
  frameTimes: () => number[];
}

export interface MapViewProps {
  nodes: MapNode[];
  edges: readonly MapEdge[];
  selected: string | null;
  /** Without one the chart shows the finished ripple. */
  ripple?: Ripple | null;
  filter?: ((node: MapNode) => boolean) | undefined;
  onSelect: (id: string | null) => void;
  /** Accessible summary of what the picture shows. */
  summary: string;
  minimap?: boolean;
  interactive?: boolean;
  ringNames?: boolean;
  ref?: Ref<MapHandle>;
}

export function MapView({ nodes, edges, selected, ripple = null, filter, onSelect, summary, minimap = false, interactive = true, ringNames = true, ref }: MapViewProps) {
  const host = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const rings = useRef<HTMLDivElement>(null);
  const map = useRef<RippleMap | null>(null);
  const reduced = useReducedMotion();
  const [failed, setFailed] = useState(false);
  const [camera, setCamera] = useState<Camera>({ x: 0, y: 0, scale: 1 });
  const select = useRef(onSelect);
  select.current = onSelect;

  useImperativeHandle(ref, () => ({
    fit: () => map.current?.fit(),
    zoom: (factor) => map.current?.zoom(factor),
    focus: (id) => map.current?.focus(id),
    frameTimes: () => map.current?.frameTimes ?? [],
  }));

  useEffect(() => {
    const element = host.current!;
    // One element per node, so names fade in and out instead of jumping between places.
    const pool = new Map<string, HTMLSpanElement>();
    const paint = (spots: LabelSpot[]): void => {
      const parent = layer.current;
      if (!parent) return;
      const wanted = new Set(spots.map((spot) => spot.id));
      for (const [id, span] of pool) {
        if (wanted.has(id) || span.dataset.leaving) continue;
        span.dataset.leaving = '1';
        span.style.opacity = '0';
        setTimeout(() => {
          if (!span.dataset.leaving) return;
          span.remove();
          pool.delete(id);
        }, 180);
      }
      for (const spot of spots) {
        let span = pool.get(spot.id);
        if (!span) {
          span = document.createElement('span');
          span.style.opacity = '0';
          pool.set(spot.id, span);
          parent.append(span);
        }
        delete span.dataset.leaving;
        const fresh = span.textContent === '';
        span.className = `map-label ${spot.side}${spot.strong ? ' strong' : ''}${spot.kind === 'feature' ? ' flows' : ''}${spot.kind === 'function' || spot.kind === 'column' || spot.kind === 'constant' ? ' codey' : ''}`;
        const opacity = spot.faded ? '0.25' : spot.label === 'NO KNOWN PATH' && !spot.strong ? '0.7' : '1';
        if (fresh) requestAnimationFrame(() => (pool.get(spot.id)?.dataset.leaving ? undefined : pool.get(spot.id)?.style.setProperty('opacity', opacity)));
        else span.style.opacity = opacity;
        span.style.transform = `translate(${spot.x.toFixed(1)}px, ${spot.y.toFixed(1)}px) ${spot.side === 'left' ? 'translate(-100%, -50%)' : spot.side === 'top' ? 'translate(-50%, -50%)' : 'translate(0, -50%)'}`;
        const text = spot.detail === '' ? spot.name : `${spot.name}\n${spot.detail}`;
        span.classList.toggle('deep', spot.detail !== '');
        span.style.width = spot.width > 0 ? `${spot.width}px` : '';
        if (span.textContent !== text) span.textContent = text;
        if (spot.detail !== '') span.style.transform = span.style.transform.replace(/-50%\)$/, '-0.7em)').replace(/translate\(0(px)?, -50%\)$/, 'translate(0, -0.7em)');
      }
    };
    let last = 0;
    const instance = new RippleMap(
      element,
      {
        onSelect: (id) => select.current(id),
        onHover: () => {},
        onFrame: (view, spots) => {
          paint(spots);
          const names = rings.current;
          if (names) {
            const { width, height } = instance.size;
            instance.layout.rings.forEach((ring, i) => {
              const tag = names.children[i] as HTMLElement | undefined;
              if (!tag) return;
              const y = (-(ring.outer + 18) - view.y) * view.scale + height / 2;
              const x = -view.x * view.scale + width / 2;
              tag.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)`;
              tag.style.display = view.scale < 0.25 || y < 8 || y > height ? 'none' : '';
              tag.textContent = ring.layer === 'change' ? '' : (RINGS.find((item) => item.layer === ring.layer)?.name ?? '');
            });
          }
          const now = performance.now();
          if (now - last > 80) {
            last = now;
            setCamera({ ...view });
          }
        },
      },
      !reduced,
    );
    map.current = instance;
    instance.start().catch((error: unknown) => {
      console.error('The map could not start', error);
      setFailed(true);
    });
    const observer = new MutationObserver(() => instance.setTheme());
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => {
      observer.disconnect();
      instance.destroy();
      map.current = null;
      for (const span of pool.values()) span.remove();
    };
  }, [reduced]);

  useEffect(() => map.current?.setData(nodes, edges), [nodes, edges, reduced]);
  useEffect(() => map.current?.setFilter(filter ?? (() => true)), [filter, nodes, reduced]);
  useEffect(() => map.current?.setSelected(selected), [selected, nodes, reduced]);
  useEffect(() => {
    const apply = (): void => map.current?.setProgress(ripple ? ripple.progress() : 1);
    apply();
    return ripple?.subscribe(apply);
  }, [ripple, reduced]);

  const onKey = (event: React.KeyboardEvent): void => {
    const instance = map.current;
    if (!instance || !interactive) return;
    const arrows: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const arrow = arrows[event.key];
    if (arrow) {
      event.preventDefault();
      if (event.shiftKey) instance.panBy(-arrow[0] * 60, -arrow[1] * 60);
      else onSelect(selected ? (instance.neighbour(selected, ...arrow) ?? selected) : (nodes.find((node) => node.changed) ?? nodes[0])?.id ?? null);
    } else if (event.key === '+' || event.key === '=') instance.zoom(1.3);
    else if (event.key === '-') instance.zoom(1 / 1.3);
    else if (event.key === '0') instance.fit();
    else if (event.key === 'Enter' && selected) instance.focus(selected);
    else if (event.key === 'Escape') onSelect(null);
    else return;
    event.preventDefault();
  };

  if (failed) {
    return (
      <div className="grid h-full place-items-center p-8 text-center">
        <p className="max-w-prose">This browser could not start WebGL, so the chart cannot be drawn. The list view holds the same information.</p>
      </div>
    );
  }
  const current = nodes.find((node) => node.id === selected);
  return (
    <div className="relative h-full w-full overflow-hidden" style={{ background: 'var(--basin)' }}>
      <div
        ref={host}
        className={`absolute inset-0 ${interactive ? '' : 'pointer-events-none'}`}
        {...(interactive ? { tabIndex: 0, role: 'application', 'aria-label': `Ripple map. ${summary} Arrow keys move between connected parts, plus and minus zoom, 0 fits everything, Enter zooms in.`, onKeyDown: onKey } : { role: 'img', 'aria-label': summary })}
      />
      <div ref={rings} className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        {ringNames && Array.from({ length: 8 }, (_, i) => <span key={i} className="map-ring flows" />)}
      </div>
      <div ref={layer} className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true" />
      {interactive && (
        <p className="sr-only" role="status">
          {current ? `${current.name}, ${current.label.toLowerCase()}` : ''}
        </p>
      )}
      {minimap && <Minimap nodes={nodes} camera={camera} map={map} />}
    </div>
  );
}
