import { Problem, Waiting } from '../components/State.tsx';
import { useApi } from '../lib/api.ts';
import { useTitle } from '../lib/hooks.ts';

interface Cell {
  text: string;
  note?: string;
}

interface Table {
  id: string;
  title: string;
  note: string;
  columns: string[];
  rows: (string | Cell)[][];
}

interface Evaluation {
  generatedAt: string;
  statement: string;
  tables: Table[];
}

export function EvaluationPage() {
  useTitle('Evaluation');
  const { data, error, reload } = useApi<Evaluation>('/api/evaluation');
  if (error && error.status !== 404) return <Problem error={error} retry={reload} />;
  if (!data && !error) return <Waiting what="Taking soundings" />;
  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6">
      <h1 className="text-3xl">How well it works</h1>
      {!data ? (
        <p className="mt-4 text-lg">Not measured yet. No numbers are shown until a run produces them.</p>
      ) : (
        <>
          <p className="mt-2 max-w-prose text-quiet">{data.statement}</p>
          {data.tables.map((table) => (
            <section key={table.id} className="mt-10">
              <h2 className="text-2xl">{table.title}</h2>
              <p className="mt-1 max-w-prose text-quiet">{table.note}</p>
              <div className="mt-3 overflow-auto" tabIndex={0} role="region" aria-label={table.title}>
                <table className="numeric w-full min-w-[36rem]">
                  <thead>
                    <tr className="text-sm text-quiet">
                      {table.columns.map((column, i) => (
                        <th key={column} scope="col" className={`py-1.5 pr-5 align-bottom ${i > 0 ? 'text-right' : ''}`}>
                          {column}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {table.rows.map((row, r) => (
                      <tr key={r} className="border-t border-contour align-top">
                        {row.map((cell, i) => {
                          const value = typeof cell === 'string' ? { text: cell } : cell;
                          return (
                            <td key={i} className={`py-1.5 pr-5 ${i > 0 ? 'text-right' : ''}`}>
                              {value.text}
                              {'note' in value && value.note && <span className="block text-sm text-quiet">{value.note}</span>}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ))}
          <p className="mt-8 text-sm text-quiet">Generated {data.generatedAt.slice(0, 16).replace('T', ' ')} from the raw files in packages/evaluation/raw with one command.</p>
        </>
      )}
    </div>
  );
}
