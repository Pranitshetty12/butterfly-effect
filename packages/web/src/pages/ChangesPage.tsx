import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Mark } from '../components/Mark.tsx';
import { Empty, Problem, Waiting } from '../components/State.tsx';
import { request, useApi } from '../lib/api.ts';
import type { Summary } from '../lib/api.ts';
import { useTitle } from '../lib/hooks.ts';
import { LABELS, LABEL_ORDER } from '../lib/labels.ts';

interface Change {
  id: string;
  title: string;
  story: string;
}

export function ChangesPage() {
  useTitle('Changes');
  const reports = useApi<{ reports: Summary[] }>('/api/reports');
  const changes = useApi<{ changes: Change[]; docker: boolean }>('/api/changes');
  if (reports.error) return <Problem error={reports.error} retry={reports.reload} />;
  if (!reports.data) return <Waiting what="Looking along the shore" />;
  const list = reports.data.reports;
  const live = list.filter((report) => report.origin === 'live').reverse();
  const recorded = list.filter((report) => report.origin === 'recorded');
  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6">
      <h1 className="text-3xl">Changes to the Tidewater Shop</h1>
      <p className="mt-2 max-w-prose text-quiet">
        Each row is a real commit on a branch of the demo shop, compared with its main branch. The shop is a separate project with its own lockfile, and the engine knows nothing about it in advance.
      </p>
      <Runner changes={changes.data?.changes ?? []} docker={changes.data?.docker ?? null} />
      {live.length > 0 && <Rows title="Run on this machine" list={live} />}
      {recorded.length > 0 ? (
        <Rows title="Recorded results" list={recorded} />
      ) : (
        <Empty title="No recorded results yet">
          <p>
            Run <code>node scripts/record-reports.mjs</code> with Docker started, then restart the server.
          </p>
        </Empty>
      )}
    </div>
  );
}

function Rows({ title, list }: { title: string; list: Summary[] }) {
  return (
    <section className="mt-8">
      <h2 className="mb-1 text-xl">{title}</h2>
      <ul>
        {list.map((report) => (
          <li key={report.id} className="border-t border-contour">
            <Link to={`/r/${report.id}`} className="-mx-2 grid gap-x-8 gap-y-1 px-2 py-3 text-fg no-underline hover:bg-basin md:grid-cols-[minmax(0,1fr)_17rem]">
              <span className="min-w-0">
                <span className="block font-chart text-lg font-medium">{report.title}</span>
                <span className="block text-quiet">{report.story}</span>
                <code className="text-quiet">
                  {report.base.commit.slice(0, 7)} to {report.head.commit.slice(0, 7)}, {report.headline}
                </code>
              </span>
              <span className="numeric flex flex-wrap content-center gap-x-5 gap-y-1 md:grid md:grid-cols-2">
                {LABEL_ORDER.filter((label) => label !== 'NO KNOWN PATH').map((label) =>
                  report.counts[label]! > 0 ? (
                    <span key={label} className="flex items-center gap-1.5">
                      <Mark label={label} />
                      {report.counts[label]} <span className="text-quiet">{LABELS[label].short}</span>
                    </span>
                  ) : null,
                )}
                {report.counts.PROVEN === 0 && <span className="text-quiet md:order-first">nothing proven</span>}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Runner({ changes, docker }: { changes: Change[]; docker: boolean | null }) {
  const navigate = useNavigate();
  const [change, setChange] = useState('');
  const [run, setRun] = useState<string | null>(null);
  const [log, setLog] = useState<string[]>([]);
  const [problem, setProblem] = useState('');

  useEffect(() => {
    if (!run) return;
    const source = new EventSource(`/api/runs/${run}/events`);
    source.addEventListener('progress', (event) => setLog((old) => [...old, (JSON.parse(event.data) as { detail: string }).detail].slice(-5)));
    source.addEventListener('done', (event) => {
      source.close();
      setRun(null);
      const { report } = JSON.parse(event.data) as { report: string };
      void navigate(`/r/${report}`);
    });
    source.addEventListener('failed', (event) => {
      source.close();
      setRun(null);
      setProblem((JSON.parse(event.data) as { error: string }).error);
    });
    return () => source.close();
  }, [run, navigate]);

  const start = async (): Promise<void> => {
    setProblem('');
    setLog([]);
    try {
      setRun((await request<{ id: string }>('/api/runs', { method: 'POST', body: JSON.stringify({ change: change || changes[0]?.id }) })).id);
    } catch (error) {
      setProblem((error as Error).message);
    }
  };
  return (
    <section className="paper mt-6 p-4">
      <h2 className="text-xl">Run one yourself</h2>
      {docker === false ? (
        <p className="mt-1 max-w-prose text-quiet">Docker is not running, so nothing can be executed on this machine. The recorded results below are complete.</p>
      ) : (
        <>
          <p className="mt-1 max-w-prose text-quiet">Both versions run in their own containers with no internet. It takes a few minutes.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <select className="field max-w-full" aria-label="Change to run" value={change || changes[0]?.id || ''} onChange={(event) => setChange(event.target.value)} disabled={run !== null}>
              {changes.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.title}
                </option>
              ))}
            </select>
            <button className="btn btn-main" disabled={run !== null || changes.length === 0} onClick={() => void start()}>
              {run ? 'Running' : 'Run this change'}
            </button>
          </div>
        </>
      )}
      {log.length > 0 && (
        <ol className="mt-3 text-sm" aria-live="polite" aria-label="Progress">
          {log.map((line, i) => (
            <li key={`${i}${line}`} className={i === log.length - 1 ? '' : 'text-quiet'}>
              {line}
            </li>
          ))}
        </ol>
      )}
      {problem && (
        <p role="alert" className="mt-3">
          {problem}
        </p>
      )}
    </section>
  );
}
