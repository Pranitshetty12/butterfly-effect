import { Link } from 'react-router';
import type { ApiError } from '../lib/api.ts';

function Rings({ broken = false }: { broken?: boolean }) {
  return (
    <svg viewBox="-60 -30 120 60" className="mb-5 h-20 w-40" aria-hidden="true" fill="none" stroke="var(--contour)">
      {[12, 24, 38, 54].map((r, i) => (
        <ellipse key={r} rx={r} ry={r * 0.42} strokeWidth="1.2" strokeDasharray={broken ? `${6 + i * 2} ${5 + i}` : undefined} />
      ))}
      {!broken && <circle r="2.5" fill="var(--contour)" stroke="none" />}
    </svg>
  );
}

export function Waiting({ what }: { what: string }) {
  return (
    <div className="appear-late mx-auto flex min-h-[50dvh] max-w-prose flex-col items-start justify-center p-6" role="status">
      <Rings />
      <p className="flows text-xl">{what}</p>
    </div>
  );
}

export function Problem({ error, retry }: { error: ApiError; retry?: () => void }) {
  return (
    <div className="mx-auto flex min-h-[50dvh] max-w-prose flex-col items-start justify-center gap-3 p-6" role="alert">
      <Rings broken />
      <h1 className="text-2xl">{error.status === 404 ? 'Nothing is recorded here' : 'This could not be loaded'}</h1>
      <p>{error.message}</p>
      <p className="flex gap-3">
        {retry && (
          <button className="btn btn-main" onClick={retry}>
            Try again
          </button>
        )}
        <Link className="btn no-underline" to="/changes">
          See all changes
        </Link>
      </p>
    </div>
  );
}

export function Empty({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex max-w-prose flex-col items-start gap-2 py-8">
      <Rings />
      <h2 className="text-xl">{title}</h2>
      <div className="text-quiet">{children}</div>
    </div>
  );
}
