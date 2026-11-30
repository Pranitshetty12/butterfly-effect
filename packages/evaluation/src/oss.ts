// Tries real commits of open-source projects and records every attempt, including failures.
// usage: node packages/evaluation/src/oss.ts <index>
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { safeGitEnv } from '@butterfly/analyzer';
import { analyzeChange, countLabels } from '@butterfly/runner';

interface Repo {
  name: string;
  license: string;
  url: string;
  commits: number;
  why: string;
}

const repo = (JSON.parse(readFileSync('packages/evaluation/oss/repos.json', 'utf8')) as Repo[])[Number(process.argv[2] ?? 0)]!;
const dir = `.butterfly/oss-${repo.name.replace('/', '-')}`;
const git = (...args: string[]): string => execFileSync('git', args, { encoding: 'utf8', env: safeGitEnv(), maxBuffer: 64_000_000 });
git('clone', '-q', '--bare', '--single-branch', repo.url, dir);
// The newest commits that touch source code. Nothing is skipped after this point.
const list = git('-C', dir, 'log', '--no-merges', '--format=%H%x09%cs%x09%s', `-${repo.commits}`, 'HEAD', '--', 'src/*.ts', ':!src/*.spec.ts', ':!src/__tests__', ':!src/__fixtures__', ':!src/generated')
  .trim()
  .split('\n')
  .map((line) => line.split('\t') as [string, string, string]);
const attempts = [];
for (const [commit, date, subject] of list) {
  const started = performance.now();
  const base = { commit, date, subject: subject.slice(0, 120) };
  try {
    const report = await analyzeChange({ repo: dir, base: `${commit}~1`, head: commit, functionRuns: 200 });
    const proven = report.proofs.filter((proof) => proof.label === 'PROVEN');
    attempts.push({
      ...base,
      outcome: report.sandbox.status === 'used' ? 'executed' : report.sandbox.status === 'skipped' ? 'nothing to execute' : 'could not execute',
      detail: report.sandbox.detail.slice(0, 300),
      changes: report.changes.length,
      labels: countLabels(report),
      functionsTried: report.proofs.length,
      unstable: report.proofs.filter((proof) => proof.label === 'UNSTABLE').length,
      proven: proven.map((proof) => ({ target: proof.target, input: proof.example?.kind === 'function' ? proof.example.argsText.slice(0, 300) : '', old: proof.example?.kind === 'function' ? JSON.stringify(proof.example.old).slice(0, 300) : '', new: proof.example?.kind === 'function' ? JSON.stringify(proof.example.new).slice(0, 300) : '' })),
      suite: report.suite ? { total: report.suite.total, oldFailed: report.suite.oldFailed.length, newlyFailed: report.suite.newlyFailed.length } : null,
      runtime: report.runtime.status,
      runtimeDetail: report.runtime.detail.slice(0, 200),
      seconds: Math.round((performance.now() - started) / 100) / 10,
    });
  } catch (error) {
    attempts.push({ ...base, outcome: 'analysis failed', detail: (error as Error).message.slice(0, 300), seconds: Math.round((performance.now() - started) / 100) / 10 });
  }
  const last = attempts.at(-1)!;
  console.log(commit.slice(0, 8), last.outcome, 'proven' in last ? last.proven.length : '', last.detail);
}
mkdirSync('packages/evaluation/raw/oss', { recursive: true });
writeFileSync(`packages/evaluation/raw/oss/${repo.name.replace('/', '-')}.json`, JSON.stringify({ ...repo, head: list[0]?.[0] ?? null, attempts }, null, 1) + '\n');
