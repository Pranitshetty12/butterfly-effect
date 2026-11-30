import { useMemo } from 'react';
import { LabelTag } from '../components/Mark.tsx';
import { KIND_NAMES, LABELS, LABEL_ORDER, RINGS, plural, where } from '../lib/labels.ts';
import type { ReportNode } from '../lib/labels.ts';
import type { MapNode } from './ripple-map.ts';

/** Everything the map holds, as a tree grouped by ring and then by label. */
export function ListView({ nodes, full, selected, onSelect }: { nodes: readonly MapNode[]; full: readonly ReportNode[]; selected: string | null; onSelect: (id: string) => void }) {
  const details = useMemo(() => new Map(full.map((node) => [node.id, node])), [full]);
  const rings = RINGS.map((ring) => ({ ...ring, nodes: nodes.filter((node) => node.layer === ring.layer) })).filter((ring) => ring.nodes.length > 0);
  return (
    <div className="flex max-w-4xl flex-col gap-6">
      {rings.map((ring) => {
        const reached = ring.nodes.filter((node) => node.label !== 'NO KNOWN PATH');
        return (
          <section key={ring.layer} aria-label={ring.name}>
            <h2 className="flows mb-1 text-xl">
              {ring.name} <span className="font-sans text-sm not-italic text-quiet">{reached.length} of {ring.nodes.length} reached</span>
            </h2>
            {LABEL_ORDER.map((label) => {
              const list = ring.nodes.filter((node) => node.label === label).sort((a, b) => (a.distance ?? 99) - (b.distance ?? 99) || (a.name < b.name ? -1 : 1));
              if (list.length === 0) return null;
              return (
                <details key={label} open={label !== 'NO KNOWN PATH'} className="border-t border-contour">
                  <summary className="cursor-pointer py-1.5">
                    <LabelTag label={label} /> <span className="ml-1 align-middle text-sm text-quiet">{plural(list.length, 'part')}</span>
                  </summary>
                  <ul className="pb-2 pl-6">
                    {list.map((node) => (
                      <li key={node.id}>
                        <button
                          aria-pressed={node.id === selected}
                          className={`grid w-full grid-cols-1 gap-x-4 px-2 py-1 text-left sm:grid-cols-[1fr_auto] ${node.id === selected ? 'bg-fg text-ink' : 'hover:bg-basin'}`}
                          onClick={() => onSelect(node.id)}
                        >
                          <span>{node.name}{node.changed && ', changed here'}</span>
                          <span className={`text-sm ${node.id === selected ? '' : 'text-quiet'}`}>
                            {where(details.get(node.id)!) || KIND_NAMES[node.kind]}
                            {node.path.length > 0 && `, ${plural(node.path.length, 'step')} away`}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </details>
              );
            })}
          </section>
        );
      })}
      {rings.length === 0 && <p className="text-quiet">Nothing matches these filters. Turn some rings or labels back on.</p>}
      <p className="max-w-prose text-sm text-quiet">{LABELS['NO KNOWN PATH'].meaning}</p>
    </div>
  );
}
