import { useMemo } from 'react';
import { Link } from 'react-router';
import { useReport } from './report-context.tsx';
import { Copy } from '../components/Code.tsx';
import { Flow } from '../components/Flow.tsx';
import { Mark } from '../components/Mark.tsx';
import { findingsOf } from '../lib/findings.ts';
import { plural } from '../lib/labels.ts';

/** The first thing to read: one sentence, one picture, and what to do next. */
export function FindingsPage() {
  const { report, summary } = useReport();
  const found = useMemo(() => findingsOf(report), [report]);
  const best = found.areas.flatMap((area) => area.requests).find((request) => request.change.before.startsWith('$')) ?? found.areas.flatMap((area) => area.requests)[0] ?? found.rules[0];
  const proof = report.proofs.find((item) => item.id === best?.proof);
  return (
    <div className="min-h-0 flex-1 overflow-auto">
      <div className="mx-auto flex w-full max-w-[84rem] flex-col gap-10 px-4 py-8 sm:px-8">
        <header className="max-w-[52rem]">
          <p className="flex items-center gap-2 text-quiet">
            <Mark label={found.tone === 'changed' ? 'PROVEN' : found.tone === 'unclear' ? 'UNKNOWN' : 'POSSIBLE'} />
            {found.tone === 'changed' ? 'Behavior changed' : found.tone === 'unclear' ? 'Not settled' : 'No difference found'}
          </p>
          <h2 className="mt-1 text-[clamp(1.8rem,3.4vw,2.75rem)]">{found.verdict}</h2>
          <p className="mt-3 text-lg text-quiet">{found.detail}</p>
        </header>
        <Flow found={found} report={summary.id} beat={summary.id} />
        <div className="flex flex-wrap items-start gap-x-12 gap-y-5 border-t border-contour pt-6">
          {found.stored.length > 0 && (
            <div>
              <h3 className="text-base text-quiet">Saved data that differs</h3>
              <p>{found.stored.join(', ')}</p>
            </div>
          )}
          {found.tests && (
            <div>
              <h3 className="text-base text-quiet">Existing tests that notice</h3>
              <p className="numeric">
                {found.tests.noticed} of {found.tests.total}
              </p>
            </div>
          )}
          <div className="ml-auto flex flex-wrap items-center gap-3">
            {proof?.test && <Copy text={proof.test} label="Copy a failing test" />}
            {proof && (
              <Link className="btn btn-main no-underline" to={`/r/${summary.id}/proof?proof=${encodeURIComponent(proof.id)}`}>
                See the proof
              </Link>
            )}
            <Link to={`/r/${summary.id}/map`}>Explore the map</Link>
          </div>
        </div>
        {report.blindSpots.length > 0 && (
          <p className="text-sm text-quiet">
            <Mark label="UNKNOWN" size={13} /> {plural(report.blindSpots.length, 'place')} in this project could not be followed. They are listed on the map page.
          </p>
        )}
      </div>
    </div>
  );
}
