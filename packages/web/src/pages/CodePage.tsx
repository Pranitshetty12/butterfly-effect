import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useReport } from './report-context.tsx';
import { CodeLines, DiffView } from '../components/Code.tsx';
import { Mark } from '../components/Mark.tsx';
import { Empty } from '../components/State.tsx';
import { LABEL_ORDER } from '../lib/labels.ts';

export function CodePage() {
  const { report, summary } = useReport();
  const [params, setParams] = useSearchParams();
  const files = useMemo(() => {
    const names = Object.keys(report.sources);
    const changed = names.filter((name) => report.sources[name]!.base !== report.sources[name]!.head);
    return { changed, reached: names.filter((name) => !changed.includes(name)) };
  }, [report]);
  const file = params.get('file') ?? files.changed[0] ?? files.reached[0];
  const source = file ? report.sources[file] : undefined;
  if (!file) {
    return (
      <div className="px-4 sm:px-6">
        <Empty title="No files to show">
          <p>This change touched nothing the analysis reads.</p>
        </Empty>
      </div>
    );
  }
  const parts = report.nodes
    .filter((node) => node.file === file && node.line !== null && node.kind !== 'type' && node.kind !== 'module')
    .sort((a, b) => a.line! - b.line!);
  const worst = (name: string) => LABEL_ORDER.find((label) => report.nodes.some((node) => node.file === name && node.label === label)) ?? 'NO KNOWN PATH';
  const button = (name: string) => (
    <li key={name}>
      <button
        aria-current={name === file ? 'true' : undefined}
        className={`flex w-full items-center gap-2 px-3 py-1 text-left text-sm ${name === file ? 'bg-fg text-ink' : 'hover:bg-basin'}`}
        onClick={() => setParams({ file: name }, { replace: true })}
      >
        <Mark label={worst(name)} />
        <span className="truncate" title={name}>
          {name}
        </span>
      </button>
    </li>
  );
  return (
    <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[18rem_minmax(0,1fr)]">
      <nav aria-label="Files" className="max-h-64 min-h-0 overflow-auto border-b border-contour px-2 py-3 lg:max-h-none lg:border-b-0 lg:border-r">
        <h2 className="px-3 pb-1 text-lg">Changed</h2>
        <ul>{files.changed.map(button)}</ul>
        {files.changed.length === 0 && <p className="px-3 text-sm text-quiet">Nothing</p>}
        <h2 className="px-3 pb-1 pt-4 text-lg">Reached</h2>
        <ul>{files.reached.map(button)}</ul>
      </nav>
      <div className="min-h-0 overflow-auto px-4 py-5 sm:px-6">
        <h2 className="mb-3 break-all text-xl">{file}</h2>
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_17rem]">
          <div className="min-w-0">
            {!source ? (
              <p>The text of this file is not part of the report.</p>
            ) : source.base !== source.head ? (
              <DiffView before={source.base ?? ''} after={source.head ?? ''} label={`Changes in ${file}`} />
            ) : (
              <CodeLines text={source.head ?? ''} from={1} to={(source.head ?? '').split('\n').length} />
            )}
          </div>
          <div>
            <h3 className="mb-1 text-lg">In this file</h3>
            <ul>
              {parts.map((node) => (
                <li key={node.id} className="border-t border-contour">
                  <Link className="flex items-center gap-2 py-1 text-sm text-fg no-underline hover:underline" to={`/r/${summary.id}/map?node=${encodeURIComponent(node.id)}`}>
                    <Mark label={node.label} />
                    <span className="truncate">{node.name}</span>
                    <span className="numeric ml-auto text-quiet">{node.line}</span>
                  </Link>
                </li>
              ))}
              {parts.length === 0 && <li className="text-sm text-quiet">No parts of the map live in this file.</li>}
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
