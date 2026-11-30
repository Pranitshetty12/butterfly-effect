import { countLabels } from '@butterfly/runner';
import type { Report } from '@butterfly/runner';

/** Repository text must not be able to move the cursor or hide output in a terminal. */
export function printable(text: string): string {
  return text.replace(/[\u0000-\u001f\u007f-\u009f‪-‮⁦-⁩]/g, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

/** GitHub renders HTML and links in summaries, so repository text goes in as plain code. */
export function markdownCode(text: string): string {
  const clean = printable(text).replaceAll('`', "'").replaceAll('|', '/').replace(/[<>]/g, (char) => (char === '<' ? '‹' : '›'));
  return `\`${clean}\``;
}

export function textReport(report: Report): string {
  const counts = countLabels(report);
  const lines = [
    `${printable(report.project)}: ${printable(report.base.rev)} -> ${printable(report.head.rev)} (${report.mode})`,
    '',
    `${report.changes.length} semantic change${report.changes.length === 1 ? '' : 's'}`,
  ];
  for (const change of report.changes) {
    const literals = change.literals.map((item) => ` ${item.before} -> ${item.after}`).join(',');
    lines.push(`  ${change.kind} ${change.nodeKind} ${printable(change.name)}${printable(literals)} (${printable(change.file)}:${change.line})${change.typeOnly ? ' types only' : ''}`);
  }
  lines.push('', `PROVEN ${counts.PROVEN}  POSSIBLE ${counts.POSSIBLE}  UNSTABLE ${counts.UNSTABLE}  UNKNOWN ${counts.UNKNOWN}  NO KNOWN PATH ${counts['NO KNOWN PATH']}`, '');
  for (const label of ['PROVEN', 'UNSTABLE'] as const) {
    for (const node of report.nodes.filter((item) => item.label === label && item.layer !== 'test')) {
      lines.push(`${label}  ${node.kind} ${printable(node.name)}`);
      const proof = report.proofs.find((item) => item.id === node.proof);
      if (proof?.example?.kind === 'function') lines.push(`        ${printable(proof.example.argsText)}`);
    }
  }
  for (const node of report.nodes.filter((item) => item.kind === 'route' || item.kind === 'feature')) {
    if (node.label === 'POSSIBLE' || node.label === 'UNKNOWN') lines.push(`${node.label}  ${node.kind} ${printable(node.name)}`);
  }
  lines.push('', `Sandbox: ${printable(report.sandbox.detail)}`, `Runtime graph: ${printable(report.runtime.detail)}`);
  return lines.join('\n') + '\n';
}

export function markdownSummary(report: Report): string {
  const counts = countLabels(report);
  const lines = [
    '## Butterfly Effect',
    '',
    `${markdownCode(report.base.commit.slice(0, 10))} compared with ${markdownCode(report.head.commit.slice(0, 10))}`,
    '',
    '| Proven | Possible | Unstable | Unknown | No known path |',
    '| --: | --: | --: | --: | --: |',
    `| ${counts.PROVEN} | ${counts.POSSIBLE} | ${counts.UNSTABLE} | ${counts.UNKNOWN} | ${counts['NO KNOWN PATH']} |`,
    '',
    '### Changes',
    '',
    ...report.changes.slice(0, 30).map((change) => `- ${change.kind} ${change.nodeKind} ${markdownCode(change.name)} in ${markdownCode(change.file)}`),
  ];
  if (report.changes.length === 0) lines.push('No semantic changes.');
  const proven = report.proofs.filter((proof) => proof.label === 'PROVEN');
  if (proven.length > 0) {
    lines.push('', '### Proven differences', '', '| Target | Reproduced | Smallest input |', '| --- | --: | --- |');
    for (const proof of proven.slice(0, 30)) {
      const input = proof.example?.kind === 'function' ? proof.example.argsText : proof.example?.scenario.steps.map((step) => `${step.method} ${step.url}`).join(' then ');
      lines.push(`| ${markdownCode(proof.target)} | ${proof.reproduction?.differed ?? 0}/${proof.reproduction?.attempts ?? 0} | ${markdownCode((input ?? '').slice(0, 160))} |`);
    }
  }
  lines.push('', 'A proven difference may be intended. "No known path" is not a promise of safety.', '');
  return lines.join('\n');
}
