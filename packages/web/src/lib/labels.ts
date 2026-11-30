import type { Label, Report } from '@butterfly/runner';

export type { Label, Report };
export type ReportNode = Report['nodes'][number];
export type Proof = Report['proofs'][number];
export type Edge = Report['edges'][number];
export type Layer = ReportNode['layer'];

/*
 * The four marks must be told apart at a glance and by colour-blind readers, so their
 * colours are checked by computation, not by eye. Every pair is at least 14 apart for
 * protan and deutan vision in both themes. Text never takes a label's colour.
 */
export interface LabelInfo {
  text: string;
  short: string;
  color: string;
  meaning: string;
}

export const LABELS: Record<Label, LabelInfo> = {
  PROVEN: { text: 'Proven', short: 'proven', color: 'var(--coral)', meaning: 'Old and new behaved differently, every time, and both agreed with themselves.' },
  POSSIBLE: { text: 'Possible', short: 'possible', color: 'var(--gold)', meaning: 'The change can reach this. No difference was found.' },
  UNSTABLE: { text: 'Unstable', short: 'unstable', color: 'var(--rust)', meaning: 'A version disagreed with itself, so nothing can be concluded.' },
  UNKNOWN: { text: 'Unknown', short: 'unknown', color: 'var(--violet)', meaning: 'The analysis or the execution could not see far enough.' },
  'NO KNOWN PATH': { text: 'No known path', short: 'no known path', color: 'var(--quiet)', meaning: 'This analysis found no route from the change to here. That is not a promise.' },
};

export const LABEL_ORDER: Label[] = ['PROVEN', 'UNSTABLE', 'POSSIBLE', 'UNKNOWN', 'NO KNOWN PATH'];

/** Rings from the drop outwards. */
export const RINGS: { layer: Layer; name: string }[] = [
  { layer: 'code', name: 'Rules' },
  { layer: 'service', name: 'Services' },
  { layer: 'data', name: 'Tables' },
  { layer: 'api', name: 'Routes' },
  { layer: 'ui', name: 'Screens' },
  { layer: 'feature', name: 'Features' },
  { layer: 'test', name: 'Tests' },
];

export const KIND_NAMES: Record<ReportNode['kind'], string> = {
  function: 'Function',
  method: 'Method',
  class: 'Class',
  type: 'Type',
  constant: 'Constant',
  module: 'Module code',
  hook: 'Server hook',
  route: 'API route',
  table: 'Table',
  column: 'Column',
  component: 'Component',
  feature: 'Feature',
  test: 'Test',
  config: 'Configuration',
};

export function plural(count: number, one: string, many = `${one}s`): string {
  return `${count.toLocaleString('en')} ${count === 1 ? one : many}`;
}

export function where(node: { file: string | null; line: number | null }): string {
  return node.file ? `${node.file}${node.line ? `:${node.line}` : ''}` : '';
}
