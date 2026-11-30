import { Link } from 'react-router';
import { useReport } from './report-context.tsx';
import { CodeLines, DiffView } from '../components/Code.tsx';
import { LabelTag, Mark } from '../components/Mark.tsx';
import { KIND_NAMES, LABELS, plural, where } from '../lib/labels.ts';

export function OverviewPanel({ onSelect }: { onSelect: (id: string) => void }) {
  const { report, summary } = useReport();
  const features = report.nodes.filter((node) => node.kind === 'feature').sort((a, b) => (a.distance ?? 99) - (b.distance ?? 99));
  const proven = report.proofs.filter((proof) => proof.label === 'PROVEN');
  const routes = proven.filter((proof) => proof.kind === 'route');
  const spots = report.blindSpots;
  return (
    <div className="flex flex-col gap-6">
      <p className="text-lg">{summary.story}</p>
      <section>
        <h2 className="mb-2 text-xl">The drop</h2>
        {report.changes.length === 0 && <p className="text-quiet">Nothing that matters to behavior changed. Formatting and comments are ignored.</p>}
        <ul className="flex flex-col gap-3">
          {report.changes.slice(0, 8).map((change) => (
            <li key={change.id}>
              <button className="mb-1 text-left hover:underline" onClick={() => onSelect(change.id)}>
                <code>{change.name}</code> <span className="text-quiet">{change.typeOnly ? 'types only' : change.kind}</span>
              </button>
              {change.before !== null && change.after !== null && change.before.length < 1500 && <DiffView before={change.before} after={change.after} label={`Change to ${change.name}`} />}
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h2 className="mb-2 text-xl">What is proven</h2>
        {proven.length === 0 ? (
          <p className="text-quiet">
            {report.sandbox.status === 'used' ? 'Old and new agreed on everything that was tried. That narrows the risk. It does not remove it.' : report.sandbox.detail}
          </p>
        ) : (
          <p>
            {plural(routes.length, 'API route')} and {plural(proven.length - routes.length, 'function')} behave differently. Every difference came back in all five repeats.{' '}
            <Link to={`/r/${summary.id}/proof`}>Read the proof</Link>
          </p>
        )}
        {report.suite && (
          <p className="mt-2">
            {report.suite.newlyFailed.length === 0
              ? `The project’s own ${plural(report.suite.total, 'test')} pass on both versions. None of them notice this change.`
              : `${report.suite.newlyFailed.length === 1 ? 'Only one' : report.suite.newlyFailed.length} of the project’s own ${plural(report.suite.total, 'test')} ${report.suite.newlyFailed.length === 1 ? 'notices' : 'notice'} this change.`}
          </p>
        )}
      </section>
      {features.length > 0 && (
        <section>
          <h2 className="mb-2 text-xl">Where it can come ashore</h2>
          <ul>
            {features.map((feature) => (
              <li key={feature.id}>
                <button className="flex w-full items-center gap-2 border-t border-contour py-1.5 text-left hover:bg-basin" onClick={() => onSelect(feature.id)}>
                  <Mark label={feature.label} />
                  <span className="flows text-lg">{feature.name}</span>
                  <span className="ml-auto text-sm text-quiet">{LABELS[feature.label].text}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section>
        <h2 className="mb-2 text-xl">Unsurveyed</h2>
        {spots.length === 0 ? (
          <p className="text-quiet">No dynamic calls, raw SQL or unsupported files were found in this project.</p>
        ) : (
          <ul className="text-sm">
            {spots.slice(0, 12).map((spot, i) => (
              <li key={i} className="border-t border-contour py-1.5">
                <Mark label="UNKNOWN" /> {spot.detail} <span className="text-quiet">in {spot.file}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

export function NodePanel({ id, onSelect }: { id: string; onSelect: (id: string | null) => void }) {
  const { report, nodes, summary } = useReport();
  const node = nodes.get(id);
  if (!node) {
    return (
      <div className="flex flex-col items-start gap-3">
        <h2 className="text-xl">This part is not in the report</h2>
        <button className="btn" onClick={() => onSelect(null)}>
          Back to the overview
        </button>
      </div>
    );
  }
  const proof = report.proofs.find((item) => item.id === node.proof);
  const change = report.changes.find((item) => item.id === id);
  const source = node.file ? report.sources[node.file] : undefined;
  const text = source?.head ?? source?.base ?? null;
  const observed = report.edges.filter((edge) => edge.origin === 'observed' && edge.from === id);
  return (
    <div className="flex flex-col gap-5">
      <div>
        <button className="mb-3 text-sm text-link hover:underline" onClick={() => onSelect(null)}>
          Back to the overview
        </button>
        <h2 className={`break-words text-2xl ${node.kind === 'feature' ? 'flows' : ''}`}>{node.name}</h2>
        <p className="text-sm text-quiet">
          {KIND_NAMES[node.kind]}
          {node.file && (
            <>
              {' in '}
              <Link to={`/r/${summary.id}/code?file=${encodeURIComponent(node.file)}&line=${node.line ?? 1}`}>{where(node)}</Link>
            </>
          )}
        </p>
      </div>
      <div className="border-l-2 pl-3" style={{ borderColor: LABELS[node.label].color, borderLeftStyle: node.label === 'UNKNOWN' ? 'dashed' : 'solid' }}>
        <LabelTag label={node.label} className="text-lg" />
        <p>{node.reason}</p>
        {proof && (
          <p className="mt-1">
            <Link to={`/r/${summary.id}/proof?proof=${encodeURIComponent(proof.id)}`}>{proof.example ? 'See old and new side by side' : 'See what was tried'}</Link>
          </p>
        )}
      </div>
      {change?.before != null && change.after !== null && <DiffView before={change.before} after={change.after} label="The change" />}
      {node.path.length > 0 && (
        <section>
          <h3 className="mb-1 text-xl">How it gets here</h3>
          <ol>
            <li className="py-1">
              <button className="hover:underline" onClick={() => node.source && onSelect(node.source)}>
                <code>{nodes.get(node.source ?? '')?.name}</code>
              </button>
            </li>
            {node.path.map((index) => {
              const edge = report.edges[index]!;
              const to = nodes.get(edge.to);
              return (
                <li key={index} className="relative border-l border-contour py-1.5 pl-4">
                  <span className="block text-sm text-quiet">
                    {edge.reason}
                    {edge.confidence !== 'certain' && `, ${edge.confidence}`}
                    {edge.origin === 'observed' && ', seen running'}
                    <span className="ml-1">
                      ({edge.file}:{edge.line})
                    </span>
                  </span>
                  <button className="flex items-center gap-1.5 text-left hover:underline" onClick={() => onSelect(edge.to)}>
                    {to && <Mark label={to.label} />}
                    <span className={to?.kind === 'feature' ? 'flows text-lg' : ''}>{to?.name}</span>
                  </button>
                </li>
              );
            })}
          </ol>
        </section>
      )}
      {observed.length > 0 && (
        <section>
          <h3 className="mb-1 text-xl">Seen running</h3>
          <p className="text-sm text-quiet">
            {plural(observed.filter((edge) => edge.to.startsWith('test:')).length, 'test')} and {plural(observed.filter((edge) => edge.to.startsWith('route:')).length, 'route')} executed this code.
          </p>
        </section>
      )}
      {text && node.line && (
        <section>
          <h3 className="mb-1 text-xl">Code</h3>
          <CodeLines text={text} from={node.line} to={Math.min((node.endLine ?? node.line) + 0, node.line + 40)} />
        </section>
      )}
    </div>
  );
}
