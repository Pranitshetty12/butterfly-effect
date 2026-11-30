import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { NodePanel, OverviewPanel } from './ImpactPanels.tsx';
import { useReport } from './report-context.tsx';
import { Mark } from '../components/Mark.tsx';
import { useCommands } from '../components/Palette.tsx';
import { essentialNodes } from '../lib/findings.ts';
import { useMedia } from '../lib/hooks.ts';
import { LABELS, LABEL_ORDER, RINGS, where } from '../lib/labels.ts';
import type { Label, Layer } from '../lib/labels.ts';
import { usePlaying, useProgress, useRipple } from '../lib/ripple.ts';
import type { Ripple } from '../lib/ripple.ts';
import { ListView } from '../map/ListView.tsx';
import { MapView } from '../map/MapView.tsx';
import type { MapHandle } from '../map/MapView.tsx';
import type { MapNode } from '../map/ripple-map.ts';

export function ImpactPage() {
  const { report, summary } = useReport();
  const [params, setParams] = useSearchParams();
  const small = useMedia('(max-width: 1023px)');
  const map = useRef<MapHandle>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [layers, setLayers] = useState<Set<Layer>>(() => new Set(RINGS.map((ring) => ring.layer).filter((layer) => layer !== 'test')));
  const [hidden, setHidden] = useState<Set<Label>>(new Set());
  const [filters, setFilters] = useState(false);
  const essential = useMemo(() => essentialNodes(report), [report]);
  const hasProof = report.nodes.some((node) => node.label === 'PROVEN');
  const [everything, setEverything] = useState(!hasProof);
  const ripple = useRipple(2800, summary.id);
  // Kept here as well as in the address, so quick key presses never act on an old selection.
  const [selected, setSelected] = useState(params.get('node'));
  const address = params.get('node');
  useEffect(() => setSelected(address), [address]);
  const view = params.get('view') === 'list' ? 'list' : 'map';

  const update = useCallback(
    (key: string, value: string | null) =>
      setParams(
        (old) => {
          const next = new URLSearchParams(old);
          if (value === null) next.delete(key);
          else next.set(key, value);
          return next;
        },
        { replace: true },
      ),
    [setParams],
  );
  const select = useCallback(
    (id: string | null) => {
      setSelected(id);
      update('node', id);
    },
    [update],
  );

  const changed = useMemo(() => new Set(report.changes.map((change) => change.id)), [report]);
  const nodes = useMemo<MapNode[]>(
    () =>
      report.nodes
        .filter((node) => node.kind !== 'type' && (everything ? layers.has(node.layer) : essential.has(node.id) || node.id === address))
        .map((node) => {
          const source = node.file ? report.sources[node.file] : undefined;
          const text = source?.head ?? source?.base;
          const code = text && node.line ? firstLines(text, node.line, node.endLine ?? node.line) : undefined;
          return { ...node, changed: changed.has(node.id), where: where(node), ...(code ? { code } : {}) };
        }),
    [report, layers, changed, everything, essential, address],
  );
  const filter = useCallback((node: MapNode) => !hidden.has(node.label) || node.changed, [hidden]);
  const commands = useMemo(
    () => report.nodes.filter((node) => node.kind !== 'type').map((node) => ({ id: node.id, name: node.name, hint: `${LABELS[node.label].text}, ${where(node) || node.kind}`, run: () => select(node.id) })),
    [report, select],
  );
  useCommands('nodes', commands);

  useEffect(() => {
    if (selected) panel.current?.scrollTo({ top: 0 });
  }, [selected]);

  const total = LABEL_ORDER.map((label) => `${summary.counts[label]} ${LABELS[label].short}`).join(', ');
  const toggle = <T,>(set: Set<T>, value: T): Set<T> => {
    const next = new Set(set);
    if (!next.delete(value)) next.add(value);
    return next;
  };

  return (
    <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(22rem,27rem)]">
      <section aria-label="Impact" className="relative flex min-h-0 flex-col">
        <div className="flex flex-wrap items-center gap-2 border-b border-contour px-4 py-1.5 text-sm sm:px-6">
          <div role="group" aria-label="View" className="flex">
            <button className="btn px-2.5 py-0.5" aria-pressed={view === 'map'} onClick={() => update('view', null)}>
              Map
            </button>
            <button className="btn -ml-px px-2.5 py-0.5" aria-pressed={view === 'list'} onClick={() => update('view', 'list')}>
              List
            </button>
          </div>
          <NodeSearch onPick={(id) => { select(id); map.current?.focus(id); }} />
          {hasProof && (
            <div role="group" aria-label="How much to show" className="flex">
              <button className="btn px-2.5 py-0.5" aria-pressed={!everything} onClick={() => setEverything(false)}>
                Proven only
              </button>
              <button className="btn -ml-px px-2.5 py-0.5" aria-pressed={everything} onClick={() => setEverything(true)}>
                Everything
              </button>
            </div>
          )}
          <button className="btn px-2.5 py-0.5" hidden={!everything} aria-expanded={filters} aria-controls="filters" onClick={() => setFilters(!filters)}>
            Filter{hidden.size > 0 || layers.size !== RINGS.length - 1 ? ', on' : ''}
          </button>
          {view === 'map' && (
            <div className="ml-auto flex" role="group" aria-label="Zoom">
              <button className="btn px-2.5 py-0.5" onClick={() => map.current?.zoom(1 / 1.4)}>
                <span aria-hidden="true">−</span>
                <span className="sr-only">Zoom out</span>
              </button>
              <button className="btn -ml-px px-2.5 py-0.5" onClick={() => map.current?.fit()}>
                Fit
              </button>
              <button className="btn -ml-px px-2.5 py-0.5" onClick={() => map.current?.zoom(1.4)}>
                <span aria-hidden="true">+</span>
                <span className="sr-only">Zoom in</span>
              </button>
            </div>
          )}
        </div>
        {filters && everything && (
          <div id="filters" className="flex flex-wrap gap-x-8 gap-y-2 border-b border-contour px-4 py-2 text-sm sm:px-6">
            <fieldset className="flex flex-wrap gap-x-4 gap-y-1">
              <legend className="sr-only">Rings</legend>
              {RINGS.map((ring) => (
                <label key={ring.layer} className="flex items-center gap-1.5">
                  <input type="checkbox" checked={layers.has(ring.layer)} onChange={() => setLayers(toggle(layers, ring.layer))} />
                  <span className="flows text-base">{ring.name}</span>
                </label>
              ))}
            </fieldset>
            <fieldset className="flex flex-wrap gap-x-4 gap-y-1">
              <legend className="sr-only">Labels</legend>
              {LABEL_ORDER.map((label) => (
                <label key={label} className="flex items-center gap-1.5">
                  <input type="checkbox" checked={!hidden.has(label)} onChange={() => setHidden(toggle(hidden, label))} />
                  <Mark label={label} /> {LABELS[label].text}
                </label>
              ))}
            </fieldset>
          </div>
        )}
        {view === 'map' ? (
          <>
            <div className="relative h-[62dvh] min-h-80 lg:h-auto lg:min-h-0 lg:flex-1">
              <MapView ref={map} nodes={nodes} edges={report.edges} selected={selected} ripple={ripple} filter={filter} onSelect={select} minimap={!small} summary={`${summary.headline}. ${total}.`} />
              <Legend counts={summary.counts} everything={everything} />
            </div>
            <Timeline ripple={ripple} />
          </>
        ) : (
          <div className="min-h-0 flex-1 overflow-auto px-4 py-4 sm:px-6">
            <ListView nodes={nodes.filter(filter)} full={report.nodes} selected={selected} onSelect={select} />
          </div>
        )}
      </section>
      <aside ref={panel} aria-label="Details" className="min-h-0 overflow-auto border-t border-contour px-4 py-5 sm:px-6 lg:border-l lg:border-t-0">
        {selected ? <NodePanel id={selected} onSelect={select} /> : <OverviewPanel onSelect={(id) => { select(id); map.current?.focus(id); }} />}
      </aside>
    </div>
  );
}

/** The opening of a piece of code, short enough to read on the map. */
function firstLines(text: string, line: number, end: number): string {
  return text
    .split('\n')
    .slice(line - 1, Math.min(end, line + 3))
    .map((item) => (item.length > 58 ? `${item.slice(0, 57)}…` : item))
    .join('\n');
}

function NodeSearch({ onPick }: { onPick: (id: string) => void }) {
  const { report } = useReport();
  const [query, setQuery] = useState('');
  const found = useMemo(() => {
    const text = query.trim().toLowerCase();
    if (!text) return [];
    return report.nodes.filter((node) => node.kind !== 'type' && node.name.toLowerCase().includes(text)).slice(0, 8);
  }, [query, report]);
  return (
    <div className="relative">
      <input
        className="field w-44 px-2.5 py-0.5 sm:w-56"
        type="search"
        placeholder="Find on the map"
        aria-label="Find on the map"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && found[0]) {
            onPick(found[0].id);
            setQuery('');
          } else if (event.key === 'Escape') setQuery('');
        }}
      />
      {found.length > 0 && (
        <ul className="paper absolute left-0 top-full z-20 mt-1 w-80 max-w-[85vw] py-1">
          {found.map((node) => (
            <li key={node.id}>
              <button
                className="flex w-full items-center gap-2 px-3 py-1 text-left hover:bg-basin focus:bg-basin"
                onClick={() => {
                  onPick(node.id);
                  setQuery('');
                }}
              >
                <Mark label={node.label} />
                <span className="truncate">{node.name}</span>
                <span className="ml-auto shrink-0 text-quiet">{node.kind}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Legend({ counts, everything }: { counts: Record<string, number>; everything: boolean }) {
  return (
    <ul className="numeric pointer-events-none absolute right-0 top-0 hidden flex-col gap-0.5 bg-basin py-2 pl-3 pr-3 text-sm text-quiet sm:flex" aria-label="Legend">
      {LABEL_ORDER.filter((label) => counts[label]! > 0 && (everything || label === 'PROVEN' || label === 'POSSIBLE')).map((label) => (
        <li key={label} className="flex items-center justify-end gap-2">
          {everything ? `${counts[label]} ` : ''}
          {everything || label === 'PROVEN' ? LABELS[label].text.toLowerCase() : 'on the way'} <Mark label={label} />
        </li>
      ))}
    </ul>
  );
}

function Timeline({ ripple }: { ripple: Ripple }) {
  const progress = useProgress(ripple);
  const playing = usePlaying(ripple);
  return (
    <div className="flex items-center gap-4 border-t border-contour px-4 py-2 text-sm sm:px-6">
      <button className="btn min-w-20 px-2.5 py-0.5" onClick={() => (playing ? ripple.pause() : ripple.play())}>
        {playing ? 'Pause' : progress >= 1 ? 'Replay' : 'Play'}
      </button>
      <label className="flex flex-1 items-center gap-3">
        <span className="flows text-base">Drop</span>
        <input
          type="range"
          min="0"
          max="1"
          step="0.005"
          value={progress}
          onChange={(event) => ripple.seek(Number(event.target.value))}
          className="h-6 flex-1 accent-fg"
          aria-label="How far the ripple has travelled"
          aria-valuetext={`${Math.round(progress * 100)} percent`}
        />
        <span className="flows text-base">Shore</span>
      </label>
    </div>
  );
}
