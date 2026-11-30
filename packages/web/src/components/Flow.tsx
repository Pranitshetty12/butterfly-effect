import { motion } from 'motion/react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { Mark } from './Mark.tsx';
import type { Area, AreaRequest, BeforeAfter, Findings } from '../lib/findings.ts';
import { useReducedMotion } from '../lib/hooks.ts';
import { plural } from '../lib/labels.ts';

/** `old became new`, with the new value carrying the weight. */
export function Became({ change, size = '' }: { change: BeforeAfter; size?: string }) {
  return (
    <span className={`numeric inline-flex max-w-full flex-wrap items-baseline gap-x-2 ${size}`}>
      <span className="min-w-0 break-words text-quiet">{change.before}</span>
      <svg viewBox="0 0 20 10" className="h-2.5 w-5 shrink-0 self-center text-quiet" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5">
        <path d="M0 5h18M14 1l4 4-4 4" />
      </svg>
      <span className="sr-only">became</span>
      <b className="min-w-0 break-words font-bold">{change.after}</b>
    </span>
  );
}

/** The drop, with rings that spread once each time `beat` changes. */
export function Drop({ beat, alive }: { beat: unknown; alive: boolean }) {
  const reduced = useReducedMotion();
  return (
    <svg viewBox="-60 -60 120 120" className="size-full" aria-hidden="true" fill="none">
      {[18, 32, 46, 58].map((r, i) => (
        <circle key={r} r={r} stroke="var(--contour)" strokeWidth="1" opacity={1 - i * 0.2} />
      ))}
      {alive && !reduced && (
        <g key={String(beat)}>
          {[0, 0.28, 0.56].map((delay) => (
            <motion.circle key={delay} stroke="var(--coral)" strokeWidth="2" initial={{ r: 8, opacity: 0.9 }} animate={{ r: 58, opacity: 0 }} transition={{ duration: 1.5, delay, ease: 'easeOut' }} />
          ))}
        </g>
      )}
      <circle r="9" fill={alive ? 'var(--coral)' : 'var(--fg)'} />
    </svg>
  );
}

interface Ribbon {
  key: string;
  d: string;
  width: number;
  strong: boolean;
  /** Ids this ribbon belongs to, for highlighting. */
  ends: string[];
  stage: number;
  order: number;
}

/** Quick to leave, slow to settle, like water. */
const FLOW = [0.22, 0.7, 0.24, 1] as const;

const STATUS_MARK = { changed: 'PROVEN', checked: 'POSSIBLE', unknown: 'UNKNOWN', apart: 'NO KNOWN PATH' } as const;

export interface FlowProps {
  found: Findings;
  /** Where the links go. Without one the rows are plain text. */
  report?: string;
  /** Leaves out the cards for the change and the functions, for use next to something that already shows them. */
  compact?: boolean;
  beat?: unknown;
}

/** Reads left to right: what changed, what answers differently, where people see it. */
export function Flow({ found, report, compact = false, beat }: FlowProps) {
  const reduced = useReducedMotion();
  const box = useRef<HTMLDivElement>(null);
  const [ribbons, setRibbons] = useState<Ribbon[]>([]);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [lit, setLit] = useState<string | null>(null);
  // Only the first drawing is staged. After that, hovering answers at once.
  const [fresh, setFresh] = useState(true);
  useEffect(() => {
    const timer = setTimeout(() => setFresh(false), 1600);
    return () => clearTimeout(timer);
  }, []);
  const showRules = !compact && found.rules.length > 0;
  const changed = found.areas.filter((area) => area.status === 'changed');
  const still = found.areas.filter((area) => area.status !== 'changed');
  // With nothing proven, the areas that were checked are the finding.
  const rows = changed.length > 0 || compact ? [...changed, ...(compact ? still : [])] : still.filter((area) => area.status !== 'apart');
  const rest = compact ? [] : changed.length > 0 ? still : still.filter((area) => area.status === 'apart');

  useLayoutEffect(() => {
    const host = box.current;
    if (!host) return;
    const measure = (): void => {
      const frame = host.getBoundingClientRect();
      const at = (selector: string): DOMRect | null => host.querySelector(selector)?.getBoundingClientRect() ?? null;
      const right = (rect: DOMRect): [number, number] => [rect.right - frame.left, rect.top + rect.height / 2 - frame.top];
      const left = (rect: DOMRect): [number, number] => [rect.left - frame.left, rect.top + Math.min(rect.height / 2, 26) - frame.top];
      const curve = ([x1, y1]: [number, number], [x2, y2]: [number, number]): string => {
        const mid = (x2 - x1) * 0.5;
        return `M${x1.toFixed(1)} ${y1.toFixed(1)}C${(x1 + mid).toFixed(1)} ${y1.toFixed(1)} ${(x2 - mid).toFixed(1)} ${y2.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`;
      };
      const out: Ribbon[] = [];
      const start = at('[data-flow="start"]');
      const card = at('[data-flow="rules"]');
      const from = start ? right(start) : null;
      if (from && compact) from[0] -= start!.width / 2 - 20;
      if (from && card) out.push({ key: 'start-rules', d: curve(from, left(card)), width: 7, strong: true, ends: ['*'], stage: 0, order: 0 });
      for (const [order, area] of rows.entries()) {
        const row = at(`[data-area="${CSS.escape(area.id)}"]`);
        if (!row || !from) continue;
        const strong = area.status === 'changed';
        const width = strong ? Math.min(8, 2 + area.requests.length * 1.6) : 1.2;
        const sources = strong && showRules ? area.via.map((id) => [id, at(`[data-rule="${CSS.escape(id)}"]`)] as const).filter((item) => item[1]) : [];
        if (sources.length === 0) out.push({ key: `start-${area.id}`, d: curve(showRules && strong && card ? right(card) : from, left(row)), width, strong, ends: [area.id], stage: showRules ? 1 : 0, order });
        for (const [id, rect] of sources) {
          const origin = right(rect!);
          if (card) origin[0] = card.right - frame.left;
          out.push({ key: `${id}-${area.id}`, d: curve(origin, left(row)), width: width / Math.sqrt(sources.length), strong, ends: [area.id, id], stage: 1, order });
        }
      }
      setSize({ width: frame.width, height: frame.height });
      setRibbons(out);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(host);
    void document.fonts.ready.then(measure);
    return () => observer.disconnect();
    // `found` covers every list used above.
  }, [found, compact, showRules]);

  const dim = (ends: string[]): boolean => lit !== null && !ends.includes('*') && !ends.includes(lit);
  const columns = compact ? 'lg:grid-cols-[9rem_minmax(0,1fr)]' : showRules ? 'lg:grid-cols-[minmax(12rem,15rem)_minmax(16rem,19rem)_minmax(0,1fr)]' : 'lg:grid-cols-[minmax(12rem,17rem)_minmax(0,1fr)]';

  return (
    <div ref={box} className={`relative grid grid-cols-1 gap-x-20 gap-y-6 ${columns}`}>
      <svg className="pointer-events-none absolute inset-0 hidden lg:block" width={size.width} height={size.height} aria-hidden="true" fill="none">
        {ribbons.map((ribbon) => (
          <motion.path
            // Lines are only drawn again when they change meaning, so dragging never flickers.
            key={`${ribbon.key}${ribbon.strong ? '!' : ''}`}
            d={ribbon.d}
            stroke={ribbon.strong ? 'var(--coral)' : 'var(--contour)'}
            strokeLinecap="round"
            initial={reduced ? false : { pathLength: 0, opacity: 0, strokeWidth: ribbon.width }}
            animate={{ pathLength: 1, strokeWidth: ribbon.width, opacity: dim(ribbon.ends) ? 0.12 : ribbon.strong ? 0.8 : 0.8 }}
            transition={{ pathLength: { duration: 0.9, delay: ribbon.stage * 0.5 + ribbon.order * 0.04, ease: FLOW }, opacity: { duration: 0.18, delay: ribbon.stage * 0.5 * Number(lit === null && fresh) }, strokeWidth: { duration: 0.3 } }}
          />
        ))}
      </svg>

      <section aria-label="What changed" className={`relative flex flex-col ${compact ? 'justify-center' : ''}`}>
        {compact ? (
          <div data-flow="start" className="mx-auto hidden aspect-square w-36 lg:block">
            <Drop beat={beat} alive={changed.length > 0} />
          </div>
        ) : (
          <>
            <h2 className="mb-2 text-base text-quiet">You changed</h2>
            <ul data-flow="start" className="paper relative flex flex-col gap-4 overflow-hidden p-4">
              {found.changes.map((change) => (
                <li key={change.id} className="relative">
                  <code className="block break-words">{change.name}</code>
                  {change.before !== null && change.after !== null && <Became change={{ what: '', before: change.before, after: change.after }} size="mt-1 text-2xl" />}
                </li>
              ))}
              {found.moreChanges > 0 && <li className="text-sm text-quiet">and {found.moreChanges} more</li>}
              {found.changes.length === 0 && <li className="text-quiet">Nothing that runs</li>}
            </ul>
          </>
        )}
      </section>

      {showRules && (
        <section aria-label="Functions that answer differently" className="relative flex flex-col">
          <h2 className="mb-2 text-base text-quiet">{plural(found.rules.length, 'function answers', 'functions answer')} differently</h2>
          <ul data-flow="rules" className="paper">
            {found.rules.slice(0, 7).map((rule) => (
              <li
                key={rule.id}
                data-rule={rule.id}
                className="flex flex-wrap items-baseline justify-between gap-x-4 border-b border-contour px-3 py-2.5 last:border-b-0"
                onMouseEnter={() => setLit(rule.id)}
                onMouseLeave={() => setLit(null)}
              >
                {report ? (
                  <Link to={`/r/${report}/proof?proof=${encodeURIComponent(rule.proof)}`} className="block text-fg no-underline hover:underline" title={rule.call}>
                    <code>{rule.name}</code>
                  </Link>
                ) : (
                  <code title={rule.call}>{rule.name}</code>
                )}
                <Became change={rule.change} size="text-sm" />
              </li>
            ))}
            {found.rules.length > 7 && <li className="px-3 py-2 text-sm text-quiet">and {found.rules.length - 7} more</li>}
          </ul>
        </section>
      )}

      <section aria-label="Where it reaches people" className="relative flex min-w-0 flex-col">
        {!compact && rows.length > 0 && <h2 className="mb-2 text-base text-quiet">{changed.length > 0 ? 'Reaches people here' : 'Checked here, and nothing differed'}</h2>}
        <ul className={`flex flex-col ${compact ? 'gap-2' : 'gap-1.5'}`}>
          {rows.map((area, i) => (
            <AreaRow key={area.id} area={area} report={report} compact={compact} calm={found.tone === 'calm'} delay={fresh || compact ? (showRules ? 0.85 : 0.4) + i * 0.04 : 0} faded={dim([area.id, ...area.via])} onLight={(on) => setLit(on ? area.id : null)} />
          ))}
        </ul>
        {rest.length > 0 && (
          <p className="mt-4 text-sm text-quiet">
            {(['unknown', 'checked', 'apart'] as const).map((status) => {
              const names = rest.filter((area) => area.status === status).map((area) => area.name);
              if (names.length === 0) return null;
              return (
                <span key={status} className="mr-5 inline-flex items-baseline gap-1.5">
                  <Mark label={STATUS_MARK[status]} size={13} />
                  {status === 'unknown' ? 'Could not tell' : status === 'checked' ? 'Reachable, no difference found' : 'No known path'}: {names.join(', ')}
                </span>
              );
            })}
          </p>
        )}
        {found.areas.length === 0 && !compact && <p className="max-w-prose text-quiet">This project has no product areas set up, so the result stops at functions. Add features to butterfly.config.json to see them here.</p>}
      </section>
    </div>
  );
}

interface RowProps {
  area: Area;
  report: string | undefined;
  compact: boolean;
  calm: boolean;
  /** Seconds until the line reaches this row, so the value appears as it arrives. */
  delay: number;
  faded: boolean;
  onLight: (on: boolean) => void;
}

function AreaRow({ area, report, compact, calm, delay, faded, onLight }: RowProps) {
  const reduced = useReducedMotion();
  const [first, ...others] = area.requests;
  const still = area.status === 'unknown' ? 'could not tell' : calm && compact ? 'as it was' : 'no difference found';
  const changed = area.status === 'changed';
  return (
    <li
      data-area={area.id}
      className={`paper border-l-[3px] px-4 transition-[opacity,border-color] duration-300 ${compact ? 'py-2.5' : 'py-1.5'} ${faded ? 'opacity-40' : ''} ${changed ? 'border-l-coral' : 'border-l-contour'}`}
      onMouseEnter={() => onLight(true)}
      onMouseLeave={() => onLight(false)}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <span className="flex items-center gap-2">
          <Mark label={STATUS_MARK[area.status]} />
          <span className="flows text-lg font-medium">{area.name}</span>
        </span>
        <motion.span
          key={first ? `${first.change.before}>${first.change.after}` : still}
          initial={reduced ? false : { opacity: 0, x: -10 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.45, delay: first ? delay : 0, ease: FLOW }}
        >
          {first ? <RequestLine request={first} /> : <span className="text-sm text-quiet">{still}</span>}
        </motion.span>
      </div>
      {!compact && report && first && (
        <details className="text-sm">
          <summary className="cursor-pointer text-quiet">{plural(area.requests.length, 'request')}</summary>
          <ul className="mt-1">
            {[first, ...others].map((request) => (
              <li key={request.id} className="flex flex-wrap items-baseline justify-between gap-x-4 border-t border-contour py-1.5">
                <Link to={`/r/${report}/proof?proof=${encodeURIComponent(request.proof)}`}>
                  <code>{request.name}</code>
                </Link>
                <RequestLine request={request} />
              </li>
            ))}
          </ul>
        </details>
      )}
    </li>
  );
}

function RequestLine({ request }: { request: AreaRequest }) {
  return (
    <span className="inline-flex flex-wrap items-baseline gap-x-2">
      <span className="text-sm text-quiet">{request.change.what}</span>
      <Became change={request.change} />
    </span>
  );
}
