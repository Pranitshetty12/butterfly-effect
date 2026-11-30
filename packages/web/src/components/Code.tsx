import { Fragment, useState } from 'react';
import { diffLines, foldDiff } from '../lib/diff.ts';

const TOKEN = /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|('(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`)|\b(\d[\d_.]*)\b|\b(import|export|from|const|let|function|return|async|await|if|else|for|of|new|type|interface|throw|try|catch|finally|switch|case|default|class|extends|readonly|true|false|null|undefined)\b/g;

/** Small, safe highlighting. Text is only ever rendered as text. */
export function Highlighted({ text }: { text: string }) {
  const parts: React.ReactNode[] = [];
  let at = 0;
  for (const match of text.matchAll(TOKEN)) {
    if (match.index > at) parts.push(text.slice(at, match.index));
    const style = match[1] ? 'text-quiet italic' : match[2] ? 'code-string' : match[3] ? 'code-number' : 'code-key';
    parts.push(
      <span key={match.index} className={style}>
        {match[0]}
      </span>,
    );
    at = match.index + match[0].length;
  }
  parts.push(text.slice(at));
  return <>{parts}</>;
}

export function Copy({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      className="btn text-sm"
      onClick={() => {
        void navigator.clipboard.writeText(text).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1600);
        });
      }}
    >
      <span aria-live="polite">{done ? 'Copied' : label}</span>
    </button>
  );
}

export function CodeBlock({ text, label }: { text: string; label: string }) {
  return (
    <pre className="paper overflow-auto p-3 leading-relaxed" tabIndex={0} aria-label={label}>
      <code>
        <Highlighted text={text} />
      </code>
    </pre>
  );
}

export function CodeLines({ text, from, to, changed }: { text: string; from: number; to: number; changed?: ReadonlySet<number> }) {
  const lines = text.split('\n').slice(from - 1, to);
  return (
    <div className="paper overflow-auto py-2 font-code text-[0.78rem] leading-relaxed" tabIndex={0} role="region" aria-label="Source code">
      <div className="w-max min-w-full">
        {lines.map((line, i) => (
          <div key={i} className={`flex pr-3 ${changed?.has(from + i) ? 'code-added' : ''}`}>
            <span className="w-11 shrink-0 select-none pr-3 text-right text-quiet">{from + i}</span>
            <span className="whitespace-pre">
              <Highlighted text={line} />
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function DiffView({ before, after, label, fold = true }: { before: string; after: string; label: string; fold?: boolean }) {
  const lines = diffLines(before, after);
  const rows = fold ? foldDiff(lines) : lines;
  return (
    <div className="paper overflow-auto py-2 font-code text-[0.78rem] leading-relaxed" tabIndex={0} role="region" aria-label={label}>
      <div className="w-max min-w-full">
        {rows.map((row, i) =>
          'fold' in row ? (
            <div key={i} className="px-3 py-1 font-sans text-sm text-quiet">
              {row.fold} unchanged lines
            </div>
          ) : (
            <div key={i} className={`flex pr-3 ${row.kind === 'removed' ? 'code-removed' : row.kind === 'added' ? 'code-added' : ''}`}>
              <span className="w-10 shrink-0 select-none pr-2 text-right text-quiet">{row.oldLine ?? ''}</span>
              <span className="w-10 shrink-0 select-none pr-2 text-right text-quiet">{row.newLine ?? ''}</span>
              <span className="w-4 shrink-0 select-none">{row.kind === 'removed' ? '−' : row.kind === 'added' ? '+' : ''}</span>
              <span className="whitespace-pre">
                <Highlighted text={row.text} />
              </span>
            </div>
          ),
        )}
      </div>
    </div>
  );
}

/** Two values side by side. Lines that differ are marked by tint, sign and weight. */
export function SideBySide({ before, after, left = 'Old', right = 'New' }: { before: string; after: string; left?: string; right?: string }) {
  const lines = diffLines(before, after);
  const column = (skip: 'added' | 'removed', kind: 'removed' | 'added', title: string) => (
    <div className="min-w-0">
      <h4 className="mb-1 font-sans text-sm text-quiet">{title}</h4>
      <div className="paper h-[calc(100%-1.75rem)] overflow-auto py-2 font-code text-[0.78rem] leading-relaxed" tabIndex={0} role="region" aria-label={`${title} result`}>
        <div className="w-max min-w-full">
          {lines
            .filter((line) => line.kind !== skip)
            .map((line, i) => (
              <div key={i} className={`flex px-2 ${line.kind === kind ? (kind === 'removed' ? 'code-removed' : 'code-added') : ''}`}>
                <span className="w-4 shrink-0 select-none">{line.kind === kind ? (kind === 'removed' ? '−' : '+') : ''}</span>
                <span className="whitespace-pre">{line.text || ' '}</span>
              </div>
            ))}
        </div>
      </div>
    </div>
  );
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {column('added', 'removed', left)}
      {column('removed', 'added', right)}
    </div>
  );
}

export function Facts({ items }: { items: [string, React.ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
      {items.map(([name, value]) => (
        <Fragment key={name}>
          <dt className="text-quiet">{name}</dt>
          <dd className="numeric min-w-0">{value}</dd>
        </Fragment>
      ))}
    </dl>
  );
}
