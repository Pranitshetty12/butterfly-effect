import { DatabaseSync } from 'node:sqlite';
import { countLabels } from '@butterfly/runner';
import type { Label, Report } from '@butterfly/runner';

export interface ReportSummary {
  id: string;
  project: string;
  title: string;
  story: string;
  base: { rev: string; commit: string };
  head: { rev: string; commit: string };
  createdAt: string;
  origin: 'recorded' | 'live';
  counts: Record<Label, number>;
  changes: number;
  headline: string;
}

export type Verdict = 'expected' | 'unexpected';

/** Reports and the judgements people add to them. */
export class Store {
  readonly #db: DatabaseSync;

  constructor(path: string) {
    this.#db = new DatabaseSync(path);
    this.#db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS reports (
        id TEXT PRIMARY KEY, summary TEXT NOT NULL, report TEXT NOT NULL, created_at TEXT NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS verdicts (
        report_id TEXT NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
        proof_id TEXT NOT NULL, verdict TEXT NOT NULL CHECK (verdict IN ('expected', 'unexpected')), at TEXT NOT NULL,
        PRIMARY KEY (report_id, proof_id)
      ) STRICT;`);
  }

  save(id: string, report: Report, about: { title: string; story: string; origin: 'recorded' | 'live' }): ReportSummary {
    const running = report.changes.filter((item) => !item.typeOnly);
    const change = running[0] ?? report.changes[0];
    const literal = change?.literals[0];
    const summary: ReportSummary = {
      id,
      project: report.project,
      title: about.title,
      story: about.story,
      base: report.base,
      head: report.head,
      createdAt: report.createdAt,
      origin: about.origin,
      counts: countLabels(report),
      changes: report.changes.length,
      headline: running.length > 1 ? `${running.length} changes: ${running.slice(0, 4).map((item) => item.name).join(', ')}` : change ? (literal ? `${change.name}: ${literal.before} became ${literal.after}` : `${change.name} ${change.kind}`) : 'No semantic change',
    };
    this.#db
      .prepare('INSERT INTO reports (id, summary, report, created_at) VALUES (?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET summary = excluded.summary, report = excluded.report, created_at = excluded.created_at')
      .run(id, JSON.stringify(summary), JSON.stringify(report), report.createdAt);
    return summary;
  }

  list(): ReportSummary[] {
    return this.#db.prepare('SELECT summary FROM reports ORDER BY rowid').all().map((row) => JSON.parse(row.summary as string) as ReportSummary);
  }

  get(id: string): { summary: ReportSummary; report: Report; verdicts: Record<string, Verdict> } | null {
    const row = this.#db.prepare('SELECT summary, report FROM reports WHERE id = ?').get(id);
    if (!row) return null;
    const verdicts: Record<string, Verdict> = {};
    for (const item of this.#db.prepare('SELECT proof_id, verdict FROM verdicts WHERE report_id = ?').all(id)) verdicts[item.proof_id as string] = item.verdict as Verdict;
    return { summary: JSON.parse(row.summary as string), report: JSON.parse(row.report as string), verdicts };
  }

  judge(reportId: string, proofId: string, verdict: Verdict | null): void {
    if (verdict === null) this.#db.prepare('DELETE FROM verdicts WHERE report_id = ? AND proof_id = ?').run(reportId, proofId);
    else {
      this.#db
        .prepare('INSERT INTO verdicts (report_id, proof_id, verdict, at) VALUES (?, ?, ?, ?) ON CONFLICT (report_id, proof_id) DO UPDATE SET verdict = excluded.verdict, at = excluded.at')
        .run(reportId, proofId, verdict, new Date().toISOString());
    }
  }

  close(): void {
    this.#db.close();
  }
}
