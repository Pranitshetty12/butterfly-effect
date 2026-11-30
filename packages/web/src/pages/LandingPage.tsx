import { AnimatePresence, motion } from 'motion/react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { LabelTag } from '../components/Mark.tsx';
import { Problem, Waiting } from '../components/State.tsx';
import { useApi } from '../lib/api.ts';
import { useMedia, useReducedMotion } from '../lib/hooks.ts';
import { LABELS, LABEL_ORDER } from '../lib/labels.ts';
import type { Label } from '../lib/labels.ts';
import { useRipple } from '../lib/ripple.ts';
import { MapView } from '../map/MapView.tsx';
import type { MapEdge, MapNode } from '../map/ripple-map.ts';

interface Invoice {
  billTo: string;
  number: string;
  issuedOn: string;
  lines: { description: string; net: string; tax: string }[];
  tax: string;
  total: string;
}

interface Landing {
  commit: string;
  recordedAt: string;
  nodes: (Pick<MapNode, 'id' | 'kind' | 'layer' | 'name' | 'changed'>)[];
  edges: MapEdge[];
  stops: {
    value: number;
    labels: Record<string, Label>;
    paths: Record<string, number[]>;
    invoice: { old: Invoice; new: Invoice; repeats: number } | null;
    proven: number;
    routes: number;
    suite: { total: number; newlyFailed: string[] } | null;
  }[];
}

export function LandingPage() {
  const { data, error, reload } = useApi<Landing>('/api/landing');
  if (error) return <Problem error={error} retry={reload} />;
  if (!data) return <Waiting what="Waiting for still water" />;
  return <Pond data={data} />;
}

/** A figure that slides down when it changes, so the eye lands on what moved. */
function Moving({ value, moved }: { value: string; moved: boolean }) {
  const reduced = useReducedMotion();
  return (
    <span className={`relative inline-block ${moved ? 'font-bold text-coral' : ''}`}>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span key={value} className="inline-block" initial={reduced ? false : { y: '-0.7em', opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={reduced ? { opacity: 0, transition: { duration: 0 } } : { y: '0.7em', opacity: 0 }} transition={{ duration: 0.35, delay: 0.3 }}>
          {value}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

function Pond({ data }: { data: Landing }) {
  const [at, setAt] = useState(0);
  const stop = data.stops[at]!;
  const small = useMedia('(max-width: 767px)');
  const ripple = useRipple(2400, at);
  const nodes = useMemo<MapNode[]>(
    () => data.nodes.map((node) => ({ ...node, label: stop.labels[node.id] ?? 'NO KNOWN PATH', distance: null, path: stop.paths[node.id] ?? [] })),
    [data, stop],
  );
  const moved = at > 0;
  const last = [...data.stops].reverse().find((item) => item.invoice)!;
  const invoice = stop.invoice;
  const paper = invoice ?? last.invoice;
  return (
    <div>
      <section className="grid min-h-[calc(100dvh-3.2rem)] grid-cols-1 lg:grid-cols-[minmax(24rem,5fr)_7fr] lg:grid-rows-[1fr_auto_auto_1fr]">
        <div className="flex flex-col justify-end gap-5 px-4 pb-4 pt-6 sm:px-8 lg:row-start-2 xl:px-12">
          <div>
            <h1 className="text-[clamp(2.3rem,3.9vw,3.5rem)] leading-[1.05]">Change one number. See what it really moves.</h1>
            <p className="mt-4 max-w-[34rem] text-lg text-quiet">
              Butterfly Effect follows a code change through functions, routes, tables and screens. Then it runs the old and new versions side by side and shows the exact input that differs.
            </p>
          </div>
          <div className="max-w-[34rem]">
            <label htmlFor="drop" className="block">
              Drag the rounding point in a small shop
            </label>
            <pre className="my-2 overflow-auto text-sm sm:text-base">
              <code>
                <span className="text-quiet">export const</span> ROUNDING_POINT = <b className="text-lg sm:text-xl">{stop.value.toFixed(3).replace(/0$/, '')}</b>;
              </code>
            </pre>
            <input
              id="drop"
              type="range"
              min={0}
              max={data.stops.length - 1}
              step={1}
              value={at}
              onChange={(event) => setAt(Number(event.target.value))}
              className="h-8 w-full accent-fg"
              aria-valuetext={`${stop.value}`}
              list="stops"
            />
            <datalist id="stops">
              {data.stops.map((item, i) => (
                <option key={item.value} value={i} />
              ))}
            </datalist>
            <div className="numeric flex justify-between text-sm text-quiet" aria-hidden="true">
              {data.stops.map((item) => (
                <span key={item.value}>{item.value}</span>
              ))}
            </div>
          </div>
        </div>
        <div className="flex flex-col gap-5 px-4 pb-6 pt-5 sm:px-8 lg:col-start-1 lg:pt-0 lg:row-start-3 xl:px-12">
          <div className="max-w-[34rem]" aria-live="polite">
            {!moved ? (
              <p>At 0.5 the water is still. Nothing has changed, so nothing is claimed.</p>
            ) : (
              <p>
                <b className="font-medium text-coral">{stop.proven} differences proven</b> across {stop.routes} API routes.
                {stop.suite && ` ${stop.suite.newlyFailed.length === 0 ? 'None' : stop.suite.newlyFailed.length === 1 ? 'Only one' : stop.suite.newlyFailed.length} of the shop’s own ${stop.suite.total} tests notice${stop.suite.newlyFailed.length === 1 ? 's' : ''}.`}
              </p>
            )}
          </div>
          {paper && (
            <div className="paper max-w-[34rem] p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                <h2 className="text-xl">Invoice {paper.old.number}</h2>
                <span className="text-sm text-quiet">
                  {paper.old.billTo}, {paper.old.issuedOn}
                </span>
              </div>
              <table className="numeric mt-2 w-full">
                <thead>
                  <tr className="text-sm text-quiet">
                    <th className="py-1">Line</th>
                    <th className="text-right">Net</th>
                    <th className="text-right">Old tax</th>
                    <th className="text-right">New tax</th>
                  </tr>
                </thead>
                <tbody>
                  {paper.old.lines.map((line, i) => (
                    <tr key={line.description} className="border-t border-contour">
                      <td className="py-1.5">{line.description}</td>
                      <td className="text-right">{line.net}</td>
                      <td className="text-right">{line.tax}</td>
                      <td className="text-right">
                        <Moving moved={moved && paper.new.lines[i]?.tax !== line.tax} value={moved ? (paper.new.lines[i]?.tax ?? '') : line.tax} />
                      </td>
                    </tr>
                  ))}
                  <tr className="border-t border-contour font-medium">
                    <td className="py-1.5" colSpan={2}>
                      Total
                    </td>
                    <td className="text-right">{paper.old.total}</td>
                    <td className="text-right">
                      <Moving moved={moved && paper.new.total !== paper.old.total} value={moved ? paper.new.total : paper.old.total} />
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          )}
          <p className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <Link className="btn btn-main no-underline" to="/r/currency-rounding">
              Open the full ripple
            </Link>
            <Link to="/r/currency-rounding/proof">Read the proof</Link>
          </p>
        </div>
        <div className="relative row-start-2 min-h-[24rem] border-y border-contour lg:col-start-2 lg:row-span-4 lg:row-start-1 lg:border-y-0 lg:border-l">
          <MapView
            nodes={nodes}
            edges={data.edges}
            selected={null}
            ripple={moved ? ripple : null}
            onSelect={() => {}}
            interactive={false}
            ringNames={!small}
            summary={moved ? `A ripple from the rounding point. ${stop.proven} parts of the shop are proven to behave differently.` : 'Still water. No part of the shop is affected.'}
          />
          <p className="absolute bottom-3 right-3 max-w-[90%] bg-basin px-2 text-right text-sm text-quiet">
            Recorded engine output from {data.recordedAt.slice(0, 10)}, shop commit {data.commit.slice(0, 7)}
          </p>
        </div>
      </section>
      <section className="border-t border-contour px-4 py-12 sm:px-8 xl:px-14">
        <h2 className="text-2xl">What the marks mean</h2>
        <p className="mt-1 max-w-prose text-quiet">A chart never leaves unsurveyed water blank, because blank looks safe. Neither does this.</p>
        <dl className="mt-5 grid max-w-5xl gap-x-10 gap-y-3 md:grid-cols-[auto_1fr]">
          {LABEL_ORDER.map((label) => (
            <div key={label} className="contents">
              <dt className="text-lg">
                <LabelTag label={label} />
              </dt>
              <dd className="pb-2 md:pb-0">{LABELS[label].meaning}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section className="border-t border-contour px-4 py-12 sm:px-8 xl:px-14">
        <h2 className="text-2xl">How a difference becomes proof</h2>
        <ol className="mt-5 grid max-w-6xl gap-x-10 gap-y-6 md:grid-cols-4">
          {[
            ['Run each version against itself', 'Old twice, new twice, with time, randomness and data held still. If a version disagrees with itself, the result is unstable and proves nothing.'],
            ['Look for a difference', 'Typed inputs are generated for functions. Recorded and generated requests are replayed against identical databases.'],
            ['Make it small', 'The first difference found is shortened until nothing more can be removed.'],
            ['Do it five more times', 'New processes, new databases. Only five out of five is called proven.'],
          ].map(([name, text], i) => (
            <li key={name}>
              <span className="numeric font-chart text-2xl text-quiet">{i + 1}</span>
              <h3 className="mt-1 text-xl">{name}</h3>
              <p className="mt-1 text-quiet">{text}</p>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
