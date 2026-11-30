import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useReport } from './report-context.tsx';
import { CodeBlock, Copy, Facts, SideBySide } from '../components/Code.tsx';
import { LabelTag, Mark } from '../components/Mark.tsx';
import { Empty } from '../components/State.tsx';
import { request } from '../lib/api.ts';
import type { Verdict } from '../lib/api.ts';
import { LABELS, LABEL_ORDER, plural } from '../lib/labels.ts';
import type { Proof } from '../lib/labels.ts';
import { Became } from '../components/Flow.tsx';
import { fieldChanges } from '../lib/fields.ts';
import { fieldName } from '../lib/findings.ts';
import { outcomeText, pretty, readable } from '../lib/values.ts';

export function ProofPage() {
  const { report, nodes } = useReport();
  const [params, setParams] = useSearchParams();
  const ordered = [...report.proofs].sort((a, b) => LABEL_ORDER.indexOf(a.label) - LABEL_ORDER.indexOf(b.label) || Number(b.kind === 'route') - Number(a.kind === 'route'));
  const start = ordered.find((proof) => proof.target === 'route:GET /api/orders/:id/invoice' && proof.example) ?? ordered[0];
  const current = ordered.find((proof) => proof.id === params.get('proof')) ?? start;
  if (!current) {
    return (
      <div className="px-4 sm:px-6">
        <Empty title="Nothing was executed">
          <p>{report.sandbox.detail}. The ripple view still shows what the change can reach.</p>
        </Empty>
      </div>
    );
  }
  return (
    <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[18rem_minmax(0,1fr)]">
      <nav aria-label="Proofs" className="max-h-56 min-h-0 overflow-auto border-b border-contour py-2 lg:max-h-none lg:border-b-0 lg:border-r">
        {LABEL_ORDER.map((label) => {
          const list = ordered.filter((proof) => proof.label === label);
          if (list.length === 0) return null;
          return (
            <details key={label} open={label === 'PROVEN' || label === 'UNSTABLE' || list.includes(current)} className="px-2">
              <summary className="cursor-pointer px-2 py-1.5">
                <LabelTag label={label} /> <span className="numeric ml-1 align-middle text-sm text-quiet">{list.length}</span>
              </summary>
              <ul>
                {list.map((proof) => (
                  <li key={proof.id}>
                    <button
                      aria-current={proof === current ? 'true' : undefined}
                      className={`w-full truncate px-3 py-1 text-left text-sm ${proof === current ? 'bg-fg text-ink' : 'hover:bg-basin'}`}
                      onClick={() => setParams({ proof: proof.id }, { replace: true })}
                    >
                      {nodes.get(proof.target)?.name ?? proof.target}
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          );
        })}
      </nav>
      <div className="min-h-0 overflow-auto px-4 py-5 sm:px-6">
        <ProofDetail key={current.id} proof={current} />
      </div>
    </div>
  );
}

function ProofDetail({ proof }: { proof: Proof }) {
  const { nodes, summary } = useReport();
  const node = nodes.get(proof.target);
  return (
    <article className="flex max-w-6xl flex-col gap-7">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 className="break-words text-2xl">{node?.name ?? proof.target}</h2>
          <p className="mt-1">
            <LabelTag label={proof.label} className="mr-3" />
            {proof.reason}
          </p>
          <p className="mt-1 text-sm">
            <Link to={`/r/${summary.id}/map?node=${encodeURIComponent(proof.target)}`}>Show it on the map</Link>
          </p>
        </div>
        {proof.label === 'PROVEN' && <VerdictButtons proof={proof} />}
      </header>
      {proof.example?.kind === 'function' && <FunctionExample example={proof.example} />}
      {proof.example?.kind === 'scenario' && <ScenarioExample example={proof.example} />}
      <Evidence proof={proof} />
      {proof.test && (
        <section>
          <div className="mb-2 flex items-center justify-between gap-4">
            <h3 className="text-xl">A test that fails on the new code</h3>
            <Copy text={proof.test} label="Copy the test" />
          </div>
          <CodeBlock text={proof.test} label="Failing test" />
        </section>
      )}
    </article>
  );
}

function VerdictButtons({ proof }: { proof: Proof }) {
  const { summary, verdicts, reload } = useReport();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const current = verdicts[proof.id] ?? null;
  const set = async (verdict: Verdict): Promise<void> => {
    setBusy(true);
    setProblem('');
    try {
      await request(`/api/reports/${encodeURIComponent(summary.id)}/verdict`, { method: 'PUT', body: JSON.stringify({ proof: proof.id, verdict: current === verdict ? null : verdict }) });
      reload();
    } catch (error) {
      setProblem((error as Error).message);
    }
    setBusy(false);
  };
  return (
    <div>
      <div role="group" aria-label="Was this difference intended?" className="flex items-center gap-2">
        <span className="text-sm text-quiet">Intended?</span>
        <button className="btn text-sm" aria-pressed={current === 'expected'} disabled={busy} onClick={() => void set('expected')}>
          Expected
        </button>
        <button className="btn text-sm" aria-pressed={current === 'unexpected'} disabled={busy} onClick={() => void set('unexpected')}>
          Unexpected
        </button>
      </div>
      {problem && (
        <p role="alert" className="mt-1 text-sm">
          {problem}
        </p>
      )}
    </div>
  );
}

type Example = NonNullable<Proof['example']>;

function FunctionExample({ example }: { example: Extract<Example, { kind: 'function' }> }) {
  return (
    <section className="flex flex-col gap-4">
      <div>
        <h3 className="mb-2 text-xl">The smallest input that shows it</h3>
        <CodeBlock text={example.argsText} label="Smallest input" />
        {example.shrinks > 0 && example.firstArgsText !== example.argsText && (
          <p className="mt-1 break-words text-sm text-quiet">
            Simplified in {plural(example.shrinks, 'step')} from <code>{example.firstArgsText.slice(0, 160)}</code>
          </p>
        )}
      </div>
      <SideBySide before={outcomeText(example.old)} after={outcomeText(example.new)} />
    </section>
  );
}

function ScenarioExample({ example }: { example: Extract<Example, { kind: 'scenario' }> }) {
  const { scenario, step } = example;
  const shown = step ?? scenario.steps.length - 1;
  return (
    <section className="flex flex-col gap-5">
      {step !== null && <Fields before={example.old[step]} after={example.new[step]} />}
      <div>
        <h3 className="mb-2 text-xl">The shortest way to see it</h3>
        <ol className="max-w-3xl">
          {scenario.steps.map((item, i) => (
            <li key={i} className={`grid grid-cols-[2rem_1fr] border-t border-contour py-2 ${i === shown ? 'font-medium' : ''}`}>
              <span className="numeric text-quiet">{i + 1}</span>
              <span className="min-w-0">
                <code className="break-all">
                  {item.method} {item.url}
                </code>
                {item.body !== undefined && <code className="block break-all font-normal text-quiet">{JSON.stringify(item.body)}</code>}
                {i === step && <span className="block text-sm font-normal text-quiet">The answer to this request differs</span>}
              </span>
            </li>
          ))}
        </ol>
        <p className="mt-1 text-sm text-quiet">
          {scenario.origin === 'shrunk' ? `Shortened from ${plural(example.originalSteps, 'request')} in “${scenario.name}”.` : `From “${scenario.name}”.`} The clock stood at {scenario.clock.replace('T', ' ').replace('.000Z', ' UTC')}.
        </p>
      </div>
      {step !== null && (
        <div>
          <h3 className="mb-2 text-xl">The full answers</h3>
          <SideBySide
            before={responseText(example.old[step])}
            after={responseText(example.new[step])}
          />
        </div>
      )}
      {example.database.length > 0 && (
        <div>
          <h3 className="mb-2 text-xl">What was stored</h3>
          <div className="overflow-auto">
            <table className="numeric w-full min-w-[34rem] text-sm">
              <thead>
                <tr className="text-quiet">
                  <th className="py-1 pr-4">Table</th>
                  <th className="pr-4">Row</th>
                  <th className="pr-4">Column</th>
                  <th className="pr-4">Old</th>
                  <th>New</th>
                </tr>
              </thead>
              <tbody>
                {example.database.flatMap((row) =>
                  (row.kind === 'changed' ? row.columns : ['(whole row)']).map((column) => (
                    <tr key={`${row.table}${row.key}${column}`} className="border-t border-contour align-top">
                      <td className="py-1.5 pr-4">{row.table}</td>
                      <td className="pr-4 text-quiet">{row.key}</td>
                      <td className="pr-4">{column}</td>
                      <td className="code-removed px-2">{row.kind === 'added' ? 'absent' : row.kind === 'removed' ? 'present' : pretty(row.before?.[column])}</td>
                      <td className="code-added px-2">{row.kind === 'added' ? 'present' : row.kind === 'removed' ? 'absent' : pretty(row.after?.[column])}</td>
                    </tr>
                  )),
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}

/** The differing fields, before the full answers. */
function Fields({ before, after }: { before: StepAnswer | undefined; after: StepAnswer | undefined }) {
  if (!before || !after) return null;
  const changes = fieldChanges({ status: before.status, ...asObject(readable(before.body)) }, { status: after.status, ...asObject(readable(after.body)) });
  return (
    <div>
      <h3 className="mb-2 text-xl">What differs</h3>
      <dl className="paper max-w-3xl border-l-[3px] border-l-coral">
        {changes.slice(0, 8).map((change) => (
          <div key={change.path} className="flex flex-wrap items-baseline justify-between gap-x-6 border-b border-contour px-4 py-2 last:border-b-0">
            <dt className="text-quiet">{change.path === 'status' ? 'status code' : fieldName(change.path)}</dt>
            <dd className="max-w-full text-xl">
              <Became change={{ what: '', before: short(pretty(change.before)), after: short(pretty(change.after)) }} />
            </dd>
          </div>
        ))}
        {changes.length > 8 && <div className="px-4 py-2 text-sm text-quiet">and {changes.length - 8} more fields</div>}
      </dl>
    </div>
  );
}

function short(text: string): string {
  const flat = text.replace(/\s+/g, ' ');
  return flat.length > 60 ? `${flat.slice(0, 59)}…` : flat;
}

type StepAnswer = Extract<Example, { kind: 'scenario' }>['old'][number];

function asObject(value: unknown): Record<string, unknown> {
  if (Array.isArray(value)) return { list: value };
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : { body: value };
}

function responseText(result: Extract<Example, { kind: 'scenario' }>['old'][number] | undefined): string {
  if (!result) return 'No answer';
  if (result.error) return `Failed: ${result.error}`;
  return `HTTP ${result.status}\n${pretty(result.body)}`;
}

function Evidence({ proof }: { proof: Proof }) {
  return (
    <section>
      <h3 className="mb-3 text-xl">Why this can be trusted</h3>
      <div className="grid gap-6 md:grid-cols-3">
        <div>
          <h4 className="mb-1 font-sans text-base font-medium">Each version against itself</h4>
          {proof.controls ? (
            <ul className="text-sm">
              {(['old', 'new'] as const).map((side) => (
                <li key={side} className="border-t border-contour py-1.5">
                  {side === 'old' ? 'Old' : 'New'} run twice: {proof.controls![side].agreed ? 'identical' : 'different'}
                  {proof.controls![side].detail && <span className="block text-quiet">{proof.controls![side].detail}</span>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-quiet">Controls did not run, so nothing can be proven here.</p>
          )}
        </div>
        <div>
          <h4 className="mb-1 font-sans text-base font-medium">Old against new, repeated</h4>
          {proof.reproduction ? (
            <>
              <ol className="flex gap-2" aria-label={`${proof.reproduction.differed} of ${proof.reproduction.attempts} repeats differed`}>
                {proof.reproduction.runs.map((run, i) => (
                  <li key={i} className="flex flex-col items-center text-sm text-quiet" title={run.differed ? 'Differed' : 'Agreed'}>
                    <Mark label={run.differed && run.oldStable && run.newStable ? 'PROVEN' : run.differed ? 'UNSTABLE' : 'NO KNOWN PATH'} size={26} />
                    {i + 1}
                  </li>
                ))}
              </ol>
              <p className="mt-1 text-sm text-quiet">
                {proof.reproduction.differed} of {proof.reproduction.attempts} differed, each in new processes{proof.kind === 'route' ? ' with new databases' : ''}.
              </p>
            </>
          ) : (
            <p className="text-sm text-quiet">There was no difference to repeat.</p>
          )}
        </div>
        <div>
          <h4 className="mb-1 font-sans text-base font-medium">How hard it looked</h4>
          <Facts
            items={[
              [proof.kind === 'route' ? 'Request sequences' : 'Inputs', proof.inputsTried.toLocaleString('en')],
              ['Time', `${(proof.durationMs / 1000).toFixed(1)} s`],
              ['Label', LABELS[proof.label].meaning],
            ]}
          />
        </div>
      </div>
    </section>
  );
}
