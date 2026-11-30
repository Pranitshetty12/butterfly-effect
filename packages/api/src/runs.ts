import { randomUUID } from 'node:crypto';
import { analyzeChange } from '@butterfly/runner';
import type { Report } from '@butterfly/runner';

export interface RunEvent {
  stage: string;
  detail: string;
  at: number;
}

export interface Run {
  id: string;
  change: string;
  state: 'running' | 'done' | 'failed';
  events: RunEvent[];
  report: string | null;
  error: string | null;
}

/** One live analysis at a time: the sandbox is heavy and this is a local tool. */
export class Runs {
  readonly #runs = new Map<string, Run>();
  readonly #listeners = new Map<string, Set<(run: Run) => void>>();
  #active: string | null = null;
  readonly #analyze: typeof analyzeChange;
  readonly #finished: (change: string, report: Report) => string;

  constructor(finished: (change: string, report: Report) => string, analyze: typeof analyzeChange = analyzeChange) {
    this.#finished = finished;
    this.#analyze = analyze;
  }

  start(change: string, repo: string): Run | null {
    if (this.#active) return null;
    const run: Run = { id: randomUUID(), change, state: 'running', events: [], report: null, error: null };
    this.#runs.set(run.id, run);
    this.#active = run.id;
    void this.#analyze({
      repo,
      base: 'main',
      head: change,
      onProgress: (stage, detail) => {
        run.events.push({ stage, detail, at: Date.now() });
        this.#notify(run);
      },
    })
      .then((report) => {
        run.report = this.#finished(change, report);
        run.state = 'done';
      })
      .catch((error: Error) => {
        run.error = error.message;
        run.state = 'failed';
      })
      .finally(() => {
        this.#active = null;
        this.#notify(run);
      });
    return run;
  }

  get(id: string): Run | null {
    return this.#runs.get(id) ?? null;
  }

  watch(id: string, listener: (run: Run) => void): () => void {
    const set = this.#listeners.get(id) ?? new Set();
    set.add(listener);
    this.#listeners.set(id, set);
    return () => set.delete(listener);
  }

  #notify(run: Run): void {
    for (const listener of this.#listeners.get(run.id) ?? []) listener(run);
  }
}
