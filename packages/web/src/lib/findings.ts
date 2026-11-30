import { fieldChanges } from './fields.ts';
import type { FieldChange } from './fields.ts';
import type { Edge, Proof, Report, ReportNode } from './labels.ts';
import { readable } from './values.ts';

/** One thing that was one way and is now another, in words short enough to read at a glance. */
export interface BeforeAfter {
  what: string;
  before: string;
  after: string;
}

export interface Rule {
  id: string;
  name: string;
  proof: string;
  call: string;
  change: BeforeAfter;
}

export interface AreaRequest {
  id: string;
  name: string;
  proof: string;
  change: BeforeAfter;
}

export type AreaStatus = 'changed' | 'checked' | 'unknown' | 'apart';

export interface Area {
  id: string;
  name: string;
  status: AreaStatus;
  requests: AreaRequest[];
  /** Ids of the changed rules whose results arrive here. Empty means straight from the change. */
  via: string[];
}

export interface Findings {
  verdict: string;
  detail: string;
  tone: 'changed' | 'calm' | 'unclear';
  changes: { id: string; name: string; before: string | null; after: string | null }[];
  moreChanges: number;
  rules: Rule[];
  areas: Area[];
  stored: string[];
  tests: { total: number; noticed: number } | null;
}

const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

function clip(text: string, length: number): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > length ? `${flat.slice(0, length - 1)}…` : flat;
}

/** `lines[0].taxCents` becomes `line 1 tax (cents)`. */
export function fieldName(path: string): string {
  const words = path
    .replace(/^list(?=\[)/, 'item')
    .replace(/(\w+?)s?\[(\d+)\]/g, (_, name: string, n: string) => `${name} ${Number(n) + 1}`)
    .split('.')
    .map((part) => part.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().replace(/ cents$/, ' (cents)'));
  return words.slice(-2).join(' ');
}

function show(value: unknown): string {
  if (value === undefined) return 'missing';
  if (value === null) return 'nothing';
  if (value === '') return '(empty)';
  return clip(typeof value === 'string' ? value : JSON.stringify(value), 44);
}

const TELLING = [/total/i, /price|amount|tax|net|cents|cost|discount|shipping/i, /due|issued|day|date|month/i, /number|name|status|stock|available/i];

/** The field a person would notice first. */
function telling(changes: readonly FieldChange[]): FieldChange | undefined {
  const rank = (change: FieldChange): number => {
    const leaf = change.path.split('.').at(-1)!;
    const kind = TELLING.findIndex((pattern) => pattern.test(leaf));
    return (kind < 0 ? TELLING.length : kind) * 10 + change.path.split(/[.[]/).length;
  };
  return [...changes].sort((a, b) => rank(a) - rank(b))[0];
}

function sameItems(a: unknown, b: unknown): boolean {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length || a.length < 2) return false;
  const sorted = (list: unknown[]): string => JSON.stringify(list.map((item) => JSON.stringify(item)).sort());
  return sorted(a) === sorted(b);
}

export function valueChange(before: unknown, after: unknown): BeforeAfter {
  if (sameItems(before, after)) {
    const old = before as unknown[];
    const next = after as unknown[];
    const at = old.findIndex((item, i) => JSON.stringify(item) !== JSON.stringify(next[i]));
    const named = (item: unknown): string => {
      const object = item !== null && typeof item === 'object' ? (item as Record<string, unknown>) : null;
      return show(object ? (object.name ?? object.sku ?? object.id ?? item) : item);
    };
    return { what: `same ${old.length} items in a new order, place ${at + 1}`, before: named(old[at]), after: named(next[at]) };
  }
  const isObject = (value: unknown): boolean => typeof value === 'object' && value !== null;
  if (isObject(before) && isObject(after)) {
    const wrap = (value: unknown): unknown => (Array.isArray(value) ? { list: value } : value);
    const change = telling(fieldChanges(wrap(before), wrap(after), '', 60));
    if (change) return described(change.path, change.before, change.after);
  }
  return { what: 'result', before: show(before), after: show(after) };
}

/** Whole cents read better as money. Only the unit changes, never the amount. */
function described(path: string, before: unknown, after: unknown): BeforeAfter {
  const cents = /cents$/i.test(path) && Number.isInteger(before) && Number.isInteger(after);
  const money = (value: unknown): string => (Number(value) / 100).toFixed(2);
  return { what: cents ? fieldName(path).replace(/ \(cents\)$/, '') : fieldName(path), before: cents ? money(before) : show(before), after: cents ? money(after) : show(after) };
}

type Example = NonNullable<Proof['example']>;

function requestChange(example: Extract<Example, { kind: 'scenario' }>): BeforeAfter {
  const { step } = example;
  if (step !== null) {
    const old = example.old[step];
    const next = example.new[step];
    if (old && next && old.status !== next.status) {
      const say = (status: number): string => (status >= 500 ? `fails (${status})` : status >= 400 ? `refused (${status})` : status >= 200 && status < 300 ? `works (${status})` : String(status));
      return { what: 'answer', before: say(old.status), after: say(next.status) };
    }
    if (old && next) return valueChange(readable(old.body), readable(next.body));
  }
  const row = example.database[0];
  if (row) {
    const column = row.columns.find((name) => TELLING.slice(0, 2).some((pattern) => pattern.test(name))) ?? row.columns[0] ?? '';
    if (row.kind === 'changed') {
      const change = described(column, row.before?.[column], row.after?.[column]);
      return { ...change, what: `stored ${row.table.toLowerCase()} ${change.what}` };
    }
    return { what: `stored ${row.table.toLowerCase()} row`, before: row.kind === 'added' ? 'absent' : 'present', after: row.kind === 'added' ? 'present' : 'absent' };
  }
  return { what: 'answer', before: 'one way', after: 'another way' };
}

function functionChange(example: Extract<Example, { kind: 'function' }>): BeforeAfter {
  const { old, new: next } = example;
  if (old.status === 'value' && next.status === 'value') return valueChange(readable(old.value), readable(next.value));
  const say = (outcome: typeof old): string => {
    if (outcome.status === 'timeout') return 'never finishes';
    if (outcome.status === 'threw') return 'fails with an error';
    return show(readable(outcome.value));
  };
  return { what: 'result', before: say(old), after: say(next) };
}

const UPWARD = new Set<Edge['kind']>(['requests', 'calls', 'references', 'renders', 'delivers']);

/** The product areas whose screens ask for this route. */
function areasOf(route: string, outgoing: Map<string, Edge[]>, nodes: Map<string, ReportNode>): string[] {
  const seen = new Set([route]);
  const queue = [route];
  const found: string[] = [];
  while (queue.length > 0) {
    for (const edge of outgoing.get(queue.shift()!) ?? []) {
      const node = nodes.get(edge.to);
      if (!node || seen.has(edge.to) || !UPWARD.has(edge.kind) || (node.layer !== 'ui' && node.layer !== 'feature')) continue;
      seen.add(edge.to);
      if (node.kind === 'feature') found.push(node.id);
      else queue.push(edge.to);
    }
  }
  return found;
}

/** Only the parts that carry a proven difference: the change, what lies on the way, and the areas it ends in. */
export function essentialNodes(report: Report): Set<string> {
  const nodes = new Map(report.nodes.map((node) => [node.id, node]));
  const keep = new Set(report.changes.filter((change) => !change.typeOnly).map((change) => change.id));
  for (const node of report.nodes) {
    if (node.label !== 'PROVEN' || node.layer === 'test') continue;
    keep.add(node.id);
    for (const index of node.path) keep.add(report.edges[index]!.from).add(report.edges[index]!.to);
  }
  const outgoing = new Map<string, Edge[]>();
  for (const edge of report.edges) outgoing.set(edge.from, [...(outgoing.get(edge.from) ?? []), edge]);
  for (const proof of report.proofs) {
    if (proof.label !== 'PROVEN' || proof.kind !== 'route') continue;
    const parent = new Map<string, string | null>([[proof.target, null]]);
    const queue = [proof.target];
    while (queue.length > 0) {
      const id = queue.shift()!;
      for (const edge of outgoing.get(id) ?? []) {
        const node = nodes.get(edge.to);
        if (!node || parent.has(edge.to) || !UPWARD.has(edge.kind) || (node.layer !== 'ui' && node.layer !== 'feature')) continue;
        parent.set(edge.to, id);
        if (node.kind !== 'feature') queue.push(edge.to);
        else for (let at: string | null = edge.to; at; at = parent.get(at) ?? null) keep.add(at);
      }
    }
  }
  return keep;
}

function subject(report: Report): string {
  const running = report.changes.filter((change) => !change.typeOnly);
  const literal = running.length === 1 && running[0]!.literals.length === 1 ? running[0]!.literals[0]! : null;
  if (literal) {
    if (/^[\d._]+$/.test(literal.before)) return 'One number';
    if (/^[<>=!&|+*/%-]+$/.test(literal.before)) return 'One comparison';
    return 'One value';
  }
  return running.length === 1 ? 'One function' : `${running.length} edits`;
}

const OTHER = 'area:other';

/** Boils a report down to what a person needs to know first. Claims nothing the report does not. */
export function findingsOf(report: Report): Findings {
  const nodes = new Map(report.nodes.map((node) => [node.id, node]));
  const outgoing = new Map<string, Edge[]>();
  for (const edge of report.edges) {
    const list = outgoing.get(edge.from);
    if (list) list.push(edge);
    else outgoing.set(edge.from, [edge]);
  }
  const running = report.changes.filter((change) => !change.typeOnly);
  const proven = report.proofs.filter((proof) => proof.label === 'PROVEN' && proof.example);

  const rules: Rule[] = proven
    .flatMap((proof) => {
      const { example } = proof;
      return example?.kind === 'function' ? [{ id: proof.target, name: nodes.get(proof.target)?.name ?? proof.target, proof: proof.id, call: clip(example.argsText, 60), change: functionChange(example) }] : [];
    })
    .sort((a, b) => (nodes.get(a.id)?.distance ?? 0) - (nodes.get(b.id)?.distance ?? 0));
  const ruleIds = new Set(rules.map((rule) => rule.id));

  const areas = new Map<string, Area>();
  for (const node of report.nodes) {
    if (node.kind !== 'feature') continue;
    const status: AreaStatus = node.label === 'NO KNOWN PATH' ? 'apart' : node.label === 'UNKNOWN' || node.label === 'UNSTABLE' ? 'unknown' : 'checked';
    areas.set(node.id, { id: node.id, name: node.name, status, requests: [], via: [] });
  }
  let routes = 0;
  let failing = 0;
  for (const proof of proven) {
    if (proof.example?.kind !== 'scenario') continue;
    const node = nodes.get(proof.target);
    const request: AreaRequest = { id: proof.target, name: node?.name ?? proof.target, proof: proof.id, change: requestChange(proof.example) };
    routes++;
    if (request.change.after.startsWith('fails')) failing++;
    // The last changed rule before the route is the one whose result arrives there.
    const last = (node?.path ?? []).map((index) => report.edges[index]!.from).filter((id) => ruleIds.has(id)).at(-1);
    let targets = areasOf(proof.target, outgoing, nodes);
    if (targets.length === 0) {
      targets = [OTHER];
      if (!areas.has(OTHER)) areas.set(OTHER, { id: OTHER, name: 'Requests no screen uses', status: 'changed', requests: [], via: [] });
    }
    for (const id of targets) {
      const area = areas.get(id)!;
      area.status = 'changed';
      area.requests.push(request);
      if (last && !area.via.includes(last)) area.via.push(last);
    }
  }
  const order: AreaStatus[] = ['changed', 'unknown', 'checked', 'apart'];
  // The most telling request speaks for its area: failures, then money, then dates.
  const weight = (request: AreaRequest): number => {
    if (request.change.after.startsWith('fails')) return -1;
    const kind = TELLING.findIndex((pattern) => pattern.test(request.change.what));
    return kind < 0 ? TELLING.length : kind;
  };
  const list = [...areas.values()].sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status) || b.requests.length - a.requests.length || (a.name < b.name ? -1 : 1));
  for (const area of list) area.requests.sort((a, b) => weight(a) - weight(b) || Number(b.change.before.startsWith('$')) - Number(a.change.before.startsWith('$')));

  const real = list.filter((area) => area.id !== OTHER);
  const changedAreas = real.filter((area) => area.status === 'changed').length;
  const unstable = report.proofs.filter((proof) => proof.label === 'UNSTABLE').length;
  const inputs = report.proofs.filter((proof) => proof.kind === 'function').reduce((sum, proof) => sum + proof.inputsTried, 0);
  let verdict: string;
  let detail: string;
  let tone: Findings['tone'] = 'calm';
  if (running.length === 0) {
    verdict = 'Nothing that runs has changed.';
    detail = 'Only formatting, comments or types differ, and those are ignored.';
  } else if (proven.length > 0) {
    tone = 'changed';
    const parts = [routes > 0 ? count(routes, 'request') : '', rules.length > 0 ? count(rules.length, 'function') : ''].filter(Boolean).join(' and ');
    const answers = routes + rules.length === 1 ? 'answers' : 'answer';
    if (routes > 0) {
      verdict = changedAreas > 0 ? `${subject(report)} changed, and ${changedAreas} of ${real.length} product areas ${changedAreas === 1 ? 'shows' : 'show'} it.` : `${count(routes, 'request')} now ${routes === 1 ? 'answers' : 'answer'} differently.`;
      detail = `${parts} ${answers} differently${failing > 0 ? `, and ${count(failing, 'request')} now ${failing === 1 ? 'fails' : 'fail'}` : ''}. Every difference came back in 5 of 5 repeats.`;
    } else {
      verdict = `${count(rules.length, 'function')} now ${rules.length === 1 ? 'answers' : 'answer'} differently${real.length > 0 ? ', but no screen showed it' : ''}.`;
      detail = real.length > 0 ? 'The difference is real for direct inputs. No request that was tried hit it, so it can still reach a screen.' : 'Every difference came back in 5 of 5 repeats.';
    }
  } else if (report.sandbox.status !== 'used') {
    tone = 'unclear';
    verdict = 'This change could not be run.';
    detail = `${report.sandbox.detail}. What it can reach is still shown.`;
  } else if (unstable > 0) {
    tone = 'unclear';
    verdict = 'No clear answer.';
    detail = `${count(unstable, 'check')} disagreed with themselves, so nothing can be concluded from them.`;
  } else {
    verdict = 'No difference was found.';
    detail = `Old and new agreed on ${inputs.toLocaleString('en')} inputs and on every request that was replayed. That narrows the risk. It does not remove it.`;
  }
  return {
    verdict,
    detail,
    tone,
    changes: running.slice(0, 4).map((change) => ({ id: change.id, name: change.name, before: change.literals.length === 1 ? change.literals[0]!.before : null, after: change.literals.length === 1 ? change.literals[0]!.after : null })),
    moreChanges: Math.max(0, running.length - 4),
    rules,
    areas: list,
    stored: report.nodes.filter((node) => node.kind === 'table' && node.label === 'PROVEN').map((node) => node.name),
    tests: report.suite ? { total: report.suite.total, noticed: report.suite.newlyFailed.length } : null,
  };
}
