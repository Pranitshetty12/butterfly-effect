import { countLabels } from './report.ts';
import type { Report } from './report.ts';

/** Every piece of repository text must pass through here before reaching HTML. */
export function escapeHtml(text: string): string {
  return text.replace(/[&<>"'`]/g, (char) => `&#${char.charCodeAt(0)};`);
}

const e = escapeHtml;

function plain(value: unknown): string {
  return e(typeof value === 'string' ? value : (JSON.stringify(value, null, 2) ?? 'undefined'));
}

/** A single self-contained file with no scripts, so nothing in a repository can run. */
export function htmlReport(report: Report): string {
  const counts = countLabels(report);
  const names = new Map(report.nodes.map((node) => [node.id, node.name]));
  const rows = report.nodes
    .filter((node) => node.layer !== 'test' && node.label !== 'NO KNOWN PATH')
    .sort((a, b) => rank(a.label) - rank(b.label) || (a.distance ?? 99) - (b.distance ?? 99))
    .map((node) => {
      const path = node.path.map((index) => names.get(report.edges[index]!.to) ?? '').join(' › ');
      return `<tr><td><b class="l ${e(node.label.toLowerCase())}">${e(node.label)}</b></td><td>${e(node.kind)}</td><td><code>${e(node.name)}</code><br><small>${e(node.file ? `${node.file}:${node.line}` : '')}</small></td><td>${e(path || node.reason)}</td></tr>`;
    })
    .join('\n');
  const proofs = report.proofs
    .filter((proof) => proof.example)
    .map((proof) => {
      const example = proof.example!;
      const body =
        example.kind === 'function'
          ? `<p>Smallest input</p><pre>${e(example.argsText)}</pre><div class="two"><div><p>Old</p><pre>${plain(example.old)}</pre></div><div><p>New</p><pre>${plain(example.new)}</pre></div></div>`
          : `<p>Smallest request sequence</p><pre>${plain(example.scenario.steps)}</pre><div class="two"><div><p>Old</p><pre>${plain(example.old)}</pre></div><div><p>New</p><pre>${plain(example.new)}</pre></div></div><p>Database rows</p><pre>${plain(example.database)}</pre>`;
      return `<section><h3>${e(proof.label)}: <code>${e(names.get(proof.target) ?? proof.target)}</code></h3><p>${e(proof.reason)}</p>${body}${proof.test ? `<p>Failing test</p><pre>${e(proof.test)}</pre>` : ''}</section>`;
    })
    .join('\n');
  const changes = report.changes
    .map((change) => {
      const literals = change.literals.map((item) => `${item.before} became ${item.after}`).join(', ');
      return `<li><b>${e(change.kind)}</b> ${e(change.nodeKind)} <code>${e(change.name)}</code> in ${e(change.file)}:${change.line}${change.typeOnly ? ' (types only)' : ''}${literals ? `: ${e(literals)}` : ''}</li>`;
    })
    .join('\n');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>Butterfly Effect report for ${e(report.project)}</title>
<style>
body{font:16px/1.55 Georgia,serif;background:#f3f5f4;color:#10242b;margin:0 auto;max-width:70rem;padding:2rem 1rem}
code,pre{font:13px/1.5 ui-monospace,monospace}pre{background:#fff;border:1px solid #c9d4d6;padding:.75rem;overflow:auto}
table{border-collapse:collapse;width:100%}td,th{text-align:left;vertical-align:top;padding:.5rem;border-top:1px solid #c9d4d6}
.l{font:600 12px/1 system-ui;white-space:nowrap;padding:.25rem .4rem;border:1px solid}.proven{color:#a3301c}.possible{color:#765300}.unknown,.unstable{color:#5b3f96}
.two{display:grid;grid-template-columns:repeat(auto-fit,minmax(18rem,1fr));gap:1rem}
</style></head><body>
<h1>${e(report.project)}</h1>
<p>${e(report.base.rev)} (${e(report.base.commit.slice(0, 10))}) compared with ${e(report.head.rev)} (${e(report.head.commit.slice(0, 10))}), ${e(report.mode)} analysis.</p>
<p>${counts.PROVEN} proven, ${counts.POSSIBLE} possible, ${counts.UNSTABLE} unstable, ${counts.UNKNOWN} unknown, ${counts['NO KNOWN PATH']} with no known path.</p>
<h2>Changes</h2><ul>${changes || '<li>No semantic changes</li>'}</ul>
<h2>Proof</h2>${proofs || '<p>No difference was demonstrated.</p>'}
<h2>Impact</h2><table><thead><tr><th>Label</th><th>Kind</th><th>Where</th><th>Path</th></tr></thead><tbody>${rows}</tbody></table>
<p>A proven difference may be intended. "No known path" means this analysis found none. It does not mean safe.</p>
</body></html>
`;
}

function rank(label: string): number {
  return ['PROVEN', 'UNSTABLE', 'POSSIBLE', 'UNKNOWN'].indexOf(label);
}
