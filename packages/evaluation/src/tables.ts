// Regenerates every published number from raw data. One command, no other inputs.
// usage: node packages/evaluation/src/tables.ts
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { median, percent } from './stats.ts';

const RAW = 'packages/evaluation/raw';

interface Raw {
  id: string;
  sandbox: { status: string; detail: string };
  seconds: number;
  predicted: Record<string, string[]>;
  labels: Record<string, string>;
  proofs: { target: string; label: string }[];
  selected: string[];
  testCount: number;
  suite: { total: number; newlyFailed: string[] } | null;
}

interface Table {
  id: string;
  title: string;
  note: string;
  columns: string[];
  rows: string[][];
}

const read = <T>(path: string): T => JSON.parse(readFileSync(path, 'utf8')) as T;
const tables: Table[] = [];

function load(set: string) {
  if (!existsSync(`${RAW}/truth-${set}.json`) || !existsSync(`${RAW}/${set}`)) return null;
  const { universe, truth } = read<{ universe: string[]; truth: Record<string, string[]> }>(`${RAW}/truth-${set}.json`);
  const labels = new Map(read<{ id: string; label: string }[]>(`packages/evaluation/cases/${set}.json`).map((item) => [item.id, item.label]));
  const files = readdirSync(`${RAW}/${set}`).filter((name) => name.endsWith('.json')).sort();
  return { universe, truth, labels, records: files.map((name) => read<Raw>(`${RAW}/${set}/${name}`)) };
}

const SETS: [string, string][] = [
  ['dev', 'development'],
  ['heldout', 'held out'],
];
const METHODS: [string, string][] = [
  ['fileImports', 'File imports'],
  ['symbolsOnly', 'Static symbols only'],
  ['static', 'Full static graph'],
  ['staticRuntime', 'Static + runtime'],
];

function reach(): void {
  const rows: string[][] = [];
  for (const [set, name] of SETS) {
    const data = load(set);
    if (!data) {
      rows.push([`${name} set`, 'Not measured yet', '', '', '']);
      continue;
    }
    const judged = new Set(data.universe.filter((id) => !id.startsWith('table:')));
    for (const [key, label] of METHODS) {
      let tp = 0;
      let predicted = 0;
      let actual = 0;
      for (const record of data.records) {
        const truth = new Set((data.truth[record.id] ?? []).filter((id) => judged.has(id)));
        const guess = new Set(record.predicted[key]!.filter((id) => judged.has(id)));
        predicted += guess.size;
        actual += truth.size;
        for (const id of truth) if (guess.has(id)) tp++;
      }
      rows.push([`${label}, ${name}`, percent(tp, predicted), percent(tp, actual), String(predicted), String(actual)]);
    }
    let tp = 0;
    let predicted = 0;
    let actual = 0;
    for (const record of data.records) {
      const truth = new Set((data.truth[record.id] ?? []).filter((id) => judged.has(id)));
      const guess = new Set(record.proofs.filter((proof) => proof.label === 'PROVEN' && judged.has(proof.target)).map((proof) => proof.target));
      predicted += guess.size;
      actual += truth.size;
      for (const id of truth) if (guess.has(id)) tp++;
    }
    rows.push([`Full system (proven), ${name}`, percent(tp, predicted), percent(tp, actual), String(predicted), String(actual)]);
  }
  tables.push({
    id: 'reach',
    title: 'What each method says is affected',
    note: 'Routes and exported domain functions, judged one by one. Truth comes from an independent program that runs both versions of the shop with its own inputs and shares no code with the engine. Reachability methods aim for recall; the full system row counts only what was proven.',
    columns: ['Method', 'Precision', 'Recall', 'Claimed', 'Truly changed'],
    rows,
  });
}

function replayed(unconfirmed: number, replays: { verdict: string }[] | null): string {
  if (unconfirmed === 0) return '0';
  if (!replays) return `${unconfirmed}, not replayed yet`;
  const real = replays.filter((item) => item.verdict === 'real difference').length;
  const fake = replays.filter((item) => item.verdict === 'NO DIFFERENCE').length;
  const open = unconfirmed - real - fake;
  return `${unconfirmed}: ${real} real when replayed, ${fake} false${open > 0 ? `, ${open} not replayed` : ''}`;
}

function proof(): void {
  const rows: string[][] = [];
  for (const [set, name] of SETS) {
    const data = load(set);
    if (!data) {
      rows.push([name, 'Not measured yet', '', '', '', '', '']);
      continue;
    }
    const judged = new Set(data.universe);
    let caught = 0;
    let changed = 0;
    let quiet = 0;
    let same = 0;
    let unconfirmed = 0;
    let proven = 0;
    let missed = 0;
    let truthful = 0;
    const replays = existsSync(`${RAW}/replay-${set}.json`) ? read<{ case: string; target: string; verdict: string }[]>(`${RAW}/replay-${set}.json`) : null;
    for (const record of data.records) {
      const truth = new Set(data.truth[record.id] ?? []);
      const hits = record.proofs.filter((item) => item.label === 'PROVEN');
      if (truth.size > 0) {
        changed++;
        if (hits.length > 0) caught++;
      } else {
        same++;
        if (hits.length === 0) quiet++;
      }
      for (const item of hits) {
        if (!judged.has(item.target)) continue;
        proven++;
        if (!truth.has(item.target)) unconfirmed++;
      }
      for (const id of truth) {
        if (id.startsWith('table:')) continue;
        truthful++;
        if (!hits.some((item) => item.target === id)) missed++;
      }
    }
    rows.push([name, percent(caught, changed), percent(quiet, same), String(proven), replayed(unconfirmed, replays), percent(missed, truthful)]);
  }
  tables.push({
    id: 'proof',
    title: 'Proof',
    note: 'A case counts as caught when at least one difference is proven. A quiet case is one where the judge found no difference and the engine proved none. The judge has its own inputs, so it can miss a difference the engine found. Every such proof was replayed in plain Node outside the engine, and counts as false only if that replay shows no difference.',
    columns: ['Set', 'Changed cases caught', 'Unchanged cases kept quiet', 'Differences proven', 'Not confirmed by the judge', 'True differences missed'],
    rows,
  });
}

function labels(): void {
  const rows: string[][] = [];
  for (const [set, name] of SETS) {
    const data = load(set);
    if (!data) {
      rows.push([name, 'Not measured yet', '', '', '']);
      continue;
    }
    const wrong = data.records.filter((record) => (data.labels.get(record.id) === 'changed') !== ((data.truth[record.id] ?? []).length > 0)).map((record) => record.id);
    rows.push([name, String(data.records.length), String([...data.labels.values()].filter((item) => item === 'changed').length), String([...data.labels.values()].filter((item) => item === 'same').length), wrong.length === 0 ? 'all' : `all but ${wrong.join(', ')}`]);
  }
  tables.push({ id: 'cases', title: 'The cases', note: 'An author-made benchmark: the same person wrote the shop, the changes and the engine. It shows how the system behaves, not how it would do on your code.', columns: ['Set', 'Cases', 'Meant to change behavior', 'Meant not to', 'Author labels the judge agrees with'], rows });
}

function unknown(): void {
  const rows: string[][] = [];
  for (const [set, name] of SETS) {
    const data = load(set);
    if (!data) {
      rows.push([name, 'Not measured yet', '', '', '', '', '']);
      continue;
    }
    const count = (label: string): number => data.records.reduce((sum, record) => sum + Object.values(record.labels).filter((item) => item === label).length, 0);
    const total = data.records.reduce((sum, record) => sum + Object.keys(record.labels).length, 0);
    const failed = data.records.filter((record) => record.sandbox.status === 'failed').length;
    rows.push([name, percent(count('UNKNOWN'), total), String(count('UNSTABLE')), String(count('PROVEN')), String(count('POSSIBLE')), String(count('NO KNOWN PATH')), String(failed)]);
  }
  tables.push({ id: 'labels', title: 'Labels given', note: 'Every node of the graph in every case.', columns: ['Set', 'Unknown rate', 'Unstable', 'Proven', 'Possible', 'No known path', 'Sandbox failures'], rows });
}

function tests(): void {
  const rows: string[][] = [];
  for (const [set, name] of SETS) {
    const data = load(set);
    if (!data) {
      rows.push([name, 'Not measured yet', '', '', '']);
      continue;
    }
    const runs = data.records.filter((record) => record.suite);
    let failing = 0;
    let missed = 0;
    let selected = 0;
    let total = 0;
    let first = 0;
    let withFailure = 0;
    for (const record of runs) {
      failing += record.suite!.newlyFailed.length;
      missed += record.suite!.newlyFailed.filter((id) => !record.selected.includes(id)).length;
      selected += record.selected.length;
      total += record.suite!.total;
      if (record.suite!.newlyFailed.length > 0) {
        withFailure++;
        if (record.suite!.newlyFailed.includes(record.selected[0]!)) first++;
      }
    }
    rows.push([name, String(runs.length), percent(missed, failing), percent(total - selected, total), percent(first, withFailure)]);
  }
  tables.push({ id: 'tests', title: 'Test selection against a full run', note: 'Every case also ran the whole suite on both versions. A miss is a test that fails only on the new version and was not selected.', columns: ['Set', 'Full runs compared', 'Failing tests missed', 'Tests saved', 'A failing test ranked first'], rows });
}

function speed(): void {
  const rows: string[][] = [];
  for (const [set, name] of SETS) {
    const data = load(set);
    if (!data) {
      rows.push([name, 'Not measured yet', '', '']);
      continue;
    }
    const seconds = data.records.map((record) => record.seconds);
    rows.push([name, `${median(seconds).toFixed(0)} s`, `${Math.min(...seconds).toFixed(0)} s`, `${Math.max(...seconds).toFixed(0)} s`]);
  }
  tables.push({ id: 'speed', title: 'Time for one full analysis', note: 'GitHub-hosted runner with 4 virtual CPUs and 16 GB, one analysis at a time, including container start.', columns: ['Set', 'Median', 'Fastest', 'Slowest'], rows });
}

function oss(): void {
  const dir = `${RAW}/oss`;
  const rows: string[][] = [];
  if (existsSync(dir)) {
    for (const name of readdirSync(dir).sort()) {
      const data = read<{ name: string; license: string; attempts: { outcome: string; proven?: unknown[]; unstable?: number; functionsTried?: number }[] }>(`${dir}/${name}`);
      const count = (outcome: string): string => String(data.attempts.filter((item) => item.outcome === outcome).length);
      const sum = (pick: (item: (typeof data.attempts)[number]) => number): string => String(data.attempts.reduce((total, item) => total + pick(item), 0));
      rows.push([`${data.name} (${data.license})`, String(data.attempts.length), count('executed'), count('nothing to execute'), count('could not execute'), count('analysis failed'), sum((item) => item.functionsTried ?? 0), sum((item) => item.proven?.length ?? 0), sum((item) => item.unstable ?? 0)]);
    }
  }
  if (rows.length === 0) rows.push(['Not measured yet', '', '', '', '', '', '', '', '']);
  tables.push({ id: 'oss', title: 'Open-source commits', note: 'The newest commits that touch source files, every attempt counted. Neither project uses Fastify or Prisma, so only functions could be executed. There is no independent truth here, so precision is not claimed.', columns: ['Project', 'Commits tried', 'Executed', 'Nothing to execute', 'Could not execute', 'Analysis failed', 'Functions compared', 'Proven', 'Unstable'], rows });
}

function drawing(): void {
  const path = `${RAW}/bench.json`;
  const rows: string[][] = [];
  if (existsSync(path)) {
    for (const run of read<{ where: string; gpu: string; results: { nodes: number; edges: number; frameMedianMs: number; frameP95Ms: number; workMedianMs: number; workP95Ms: number }[] }[]>(path)) {
      for (const item of run.results) rows.push([`${item.nodes} nodes, ${run.where}`, String(item.edges), `${item.frameMedianMs} ms`, `${item.frameP95Ms} ms`, `${item.workMedianMs} ms`, `${item.workP95Ms} ms`]);
    }
  }
  if (rows.length === 0) rows.push(['Not measured yet', '', '', '', '', '']);
  tables.push({ id: 'drawing', title: 'Drawing speed while zooming', note: 'A made-up graph, zooming for five seconds at 1440 by 900. Frame is the time between frames, so it cannot fall below the screen’s refresh. Work is the script time spent on each frame.', columns: ['Graph', 'Edges', 'Frame, median', 'Frame, 95%', 'Work, median', 'Work, 95%'], rows });
}

labels();
reach();
proof();
unknown();
tests();
speed();
oss();
drawing();
const out = {
  generatedAt: new Date().toISOString(),
  statement: 'The benchmark was made by the author of the engine on the author’s own demo shop: 32 cases were used while building, 16 were held out and run once. Counts and 95% intervals are shown so you can judge how little or how much they say.',
  tables,
};
writeFileSync('fixtures/evaluation.json', JSON.stringify(out, null, 1) + '\n');
const escape = (text: string): string => text.replaceAll('|', '\\|');
const markdown = tables.map((table) => `### ${table.title}\n\n${table.note}\n\n| ${table.columns.map(escape).join(' | ')} |\n| ${table.columns.map((_, i) => (i === 0 ? '---' : '--:')).join(' | ')} |\n${table.rows.map((row) => `| ${table.columns.map((_, i) => escape(row[i] ?? '')).join(' | ')} |`).join('\n')}`).join('\n\n');
writeFileSync('docs/EVALUATION_TABLES.md', `<!-- Generated by packages/evaluation/src/tables.ts. Do not edit. -->\n\n# Evaluation tables\n\n${out.statement}\n\n${markdown}\n`);
console.log(tables.map((table) => `${table.title}\n${table.rows.map((row) => `  ${row.join(' | ')}`).join('\n')}`).join('\n\n'));
