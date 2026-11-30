import { motion } from 'motion/react';
import { useEffect, useMemo, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate, useParams } from 'react-router';

import { useCommands } from '../components/Palette.tsx';
import { Problem, Waiting } from '../components/State.tsx';
import { useApi } from '../lib/api.ts';
import type { Loaded } from '../lib/api.ts';
import { useReducedMotion, useTitle } from '../lib/hooks.ts';
import { LABELS, plural, where } from '../lib/labels.ts';
import { download, shareImage } from '../lib/share.ts';
import { ReportContext } from './report-context.tsx';

export function ReportPage() {
  const { id } = useParams();
  const { pathname } = useLocation();
  const reduced = useReducedMotion();
  const { data, error, reload } = useApi<Loaded>(`/api/reports/${encodeURIComponent(id ?? '')}`);
  const [sharing, setSharing] = useState('');
  useTitle(data?.summary.title ?? 'Report');
  useEffect(() => setSharing(''), [id]);
  const context = useMemo(() => (data ? { ...data, reload, nodes: new Map(data.report.nodes.map((node) => [node.id, node])) } : null), [data, reload]);
  const navigate = useNavigate();
  const commands = useMemo(
    () =>
      (data?.report.nodes ?? [])
        .filter((node) => node.kind !== 'type')
        .map((node) => ({ id: node.id, name: node.name, hint: `${LABELS[node.label].text}, ${where(node) || node.kind}`, run: () => void navigate(`/r/${id}/map?node=${encodeURIComponent(node.id)}`) })),
    [data, id, navigate],
  );
  useCommands('nodes', commands);
  if (error) return <Problem error={error} retry={reload} />;
  if (!context) return <Waiting what="Reading the chart" />;
  const { summary, report } = context;
  const tab = ({ isActive }: { isActive: boolean }): string => `-mb-px border-b-2 px-1 py-1.5 text-fg no-underline ${isActive ? 'border-fg' : 'border-transparent hover:border-contour'}`;
  const share = async (): Promise<void> => {
    setSharing('Drawing the image');
    try {
      download(await shareImage(report, summary.title, summary.headline), `butterfly-${summary.id}.png`);
      setSharing('Saved');
    } catch (problem) {
      setSharing((problem as Error).message);
    }
  };
  return (
    <ReportContext value={context}>
      <div className="border-b border-contour px-4 pt-3 sm:px-6">
        <div className="flex flex-wrap items-end gap-x-8 gap-y-2">
          <div className="min-w-0">
            <h1 className="text-2xl">{summary.title}</h1>
            <p className="text-quiet">
              <code className="text-fg">{summary.headline}</code>
              <span className="ml-3 inline-block text-sm">{summary.origin === 'recorded' ? 'Recorded engine output' : 'Run on this machine'}</span>
            </p>
          </div>

        </div>
        <nav aria-label="Report" className="mt-2 flex flex-wrap items-center gap-x-3 sm:gap-x-6">
          <NavLink end to={`/r/${summary.id}`} className={tab}>
            Findings
          </NavLink>
          <NavLink to={`/r/${summary.id}/proof`} className={tab}>
            Proof
          </NavLink>
          <NavLink to={`/r/${summary.id}/map`} className={tab}>
            Map
          </NavLink>
          <NavLink to={`/r/${summary.id}/code`} className={tab}>
            Code
          </NavLink>
          <NavLink to={`/r/${summary.id}/tests`} className={tab}>
            Tests
          </NavLink>
          <span className="ml-auto flex items-center gap-3 pb-1 text-sm">
            <span role="status" className="text-quiet">
              {sharing}
            </span>
            <button className="btn px-2.5 py-0.5 text-sm" onClick={() => void share()}>
              Save image
            </button>
          </span>
        </nav>
        <p className="sr-only">{plural(report.nodes.length, 'part')} analysed.</p>
      </div>
      <motion.div key={pathname} className="flex min-h-0 flex-1 flex-col" initial={reduced ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.22, ease: 'easeOut' }}>
        <Outlet />
      </motion.div>
    </ReportContext>
  );
}
