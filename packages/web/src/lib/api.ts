import { useEffect, useState } from 'react';
import type { Report } from './labels.ts';

export interface Summary {
  id: string;
  project: string;
  title: string;
  story: string;
  base: { rev: string; commit: string };
  head: { rev: string; commit: string };
  createdAt: string;
  origin: 'recorded' | 'live';
  counts: Record<string, number>;
  changes: number;
  headline: string;
}

export type Verdict = 'expected' | 'unexpected';

export interface Loaded {
  summary: Summary;
  report: Report;
  verdicts: Record<string, Verdict>;
}

export class ApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function request<T>(url: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, { ...init, headers: { 'x-butterfly': '1', ...(init.body ? { 'content-type': 'application/json' } : {}) } });
  } catch {
    throw new ApiError(0, 'The Butterfly server is not answering. Start it again and reload.');
  }
  const body = (await response.json().catch(() => null)) as { message?: string } | null;
  if (!response.ok) throw new ApiError(response.status, body?.message ?? `The server answered ${response.status}.`);
  return body as T;
}

export interface Loading<T> {
  data: T | null;
  error: ApiError | null;
  reload: () => void;
}

const cache = new Map<string, unknown>();

export function useApi<T>(url: string | null): Loading<T> {
  const [state, setState] = useState<{ url: string | null; data: T | null; error: ApiError | null }>({ url, data: url ? ((cache.get(url) as T) ?? null) : null, error: null });
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (!url) return;
    let live = true;
    setState({ url, data: (cache.get(url) as T) ?? null, error: null });
    request<T>(url).then(
      (data) => {
        cache.set(url, data);
        if (live) setState({ url, data, error: null });
      },
      (error: ApiError) => live && setState({ url, data: null, error }),
    );
    return () => {
      live = false;
    };
  }, [url, round]);
  const fresh = state.url === url;
  return { data: fresh ? state.data : null, error: fresh ? state.error : null, reload: () => setRound((n) => n + 1) };
}
