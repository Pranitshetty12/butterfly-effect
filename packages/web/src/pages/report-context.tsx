import { createContext, use } from 'react';
import type { Loaded } from '../lib/api.ts';

export interface ReportContext extends Loaded {
  reload: () => void;
  nodes: Map<string, Loaded['report']['nodes'][number]>;
}

export const ReportContext = createContext<ReportContext | null>(null);

export function useReport(): ReportContext {
  const value = use(ReportContext);
  if (!value) throw new Error('useReport needs a report page around it');
  return value;
}
