import { Link } from 'react-router';
import { useReport } from './report-context.tsx';
import { Empty } from '../components/State.tsx';
import { plural } from '../lib/labels.ts';

export function TestsPage() {
  const { report, summary } = useReport();
  const failing = new Set(report.suite?.newlyFailed ?? []);
  const top = Math.max(1, ...report.tests.map((test) => test.score));
  return (
    <div className="min-h-0 flex-1 overflow-auto px-4 py-6 sm:px-6">
      <div className="grid max-w-6xl gap-8 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <section>
          <h2 className="mb-1 text-xl">Run these first</h2>
          <p className="mb-4 max-w-prose text-quiet">
            Tests that executed the changed code come first, then the ones that can reach it. This order saves time. It does not replace a full run.
          </p>
          {report.tests.length === 0 ? (
            <Empty title="No test reaches this change">
              <p>Either nothing that runs has changed, or the project has no test the analysis can connect to it.</p>
            </Empty>
          ) : (
            <ol>
              {report.tests.map((test, i) => (
                <li key={test.id} className="grid grid-cols-[2.5rem_minmax(0,1fr)_5rem] items-start gap-2 border-t border-contour py-2">
                  <span className="numeric text-quiet">{i + 1}</span>
                  <span className="min-w-0">
                    <Link className="text-fg" to={`/r/${summary.id}/map?node=${encodeURIComponent(test.id)}`}>
                      {test.name}
                    </Link>
                    {failing.has(test.id) && <b className="ml-2 font-medium">fails on the new version</b>}
                    <span className="block text-sm text-quiet">
                      {test.reason} {test.file}
                    </span>
                  </span>
                  <span className="text-right text-sm text-quiet">
                    {i === 0 && <span className="block">closeness</span>}
                    <span className="mt-2 block h-1.5 bg-basin" title={`Score ${test.score}`}>
                      <span className="block h-full bg-quiet" style={{ width: `${(test.score / top) * 100}%` }} />
                    </span>
                  </span>
                </li>
              ))}
            </ol>
          )}
        </section>
        <aside className="flex flex-col gap-5">
          <div>
            <h2 className="mb-1 text-xl">The full run</h2>
            {report.suite ? (
              <p>
                All {plural(report.suite.total, 'test')} were run on both versions.{' '}
                {report.suite.newlyFailed.length === 0 ? 'Not one result changed.' : `${plural(report.suite.newlyFailed.length, 'test fails', 'tests fail')} only on the new version.`}
              </p>
            ) : (
              <p className="text-quiet">{report.runtime.detail}</p>
            )}
          </div>
          <div>
            <h2 className="mb-1 text-xl">How it was observed</h2>
            <p className="text-quiet">
              {report.runtime.detail}. {plural(report.runtime.observedEdges, 'observed link')} were recorded and kept apart from the inferred ones.
            </p>
          </div>
          <p>
            <b className="font-medium">
              {report.tests.length} of {report.testCount}
            </b>{' '}
            tests are selected for this change.
          </p>
        </aside>
      </div>
    </div>
  );
}
