// Condenses the recorded engine output behind the landing page slider. Adds nothing of its own.
import { readFileSync, writeFileSync } from 'node:fs';
import { expandReport } from '../packages/runner/src/compact.ts';

const read = (id) => expandReport(JSON.parse(readFileSync(`fixtures/recorded/${id}.json`, 'utf8')));
const stops = [
  { value: 0.499, id: 'landing-0.499' },
  { value: 0.495, id: 'landing-0.495' },
  { value: 0.49, id: 'landing-0.49' },
].map((stop) => ({ ...stop, report: read(stop.id) }));
const hero = stops.at(-1).report;
const changed = new Set(hero.changes.map((change) => change.id));
const keep = (node) => node.layer !== 'test' && node.kind !== 'column' && node.kind !== 'type';
const nodes = hero.nodes.filter(keep).map(({ id, kind, layer, name }) => ({ id, kind, layer, name, changed: changed.has(id) }));
const ids = new Set(nodes.map((node) => node.id));
const edges = hero.edges.filter((edge) => ids.has(edge.from) && ids.has(edge.to)).map(({ from, to, kind, origin, confidence }) => ({ from, to, kind, origin, confidence }));
const invoice = (report) => {
  const proof = report.proofs.find((item) => item.target === 'route:GET /api/orders/:id/invoice');
  if (proof?.example?.kind !== 'scenario' || proof.example.step === null) return null;
  const { example } = proof;
  return { steps: example.scenario.steps, old: example.old[example.step].body, new: example.new[example.step].body, repeats: proof.reproduction.differed };
};
const out = {
  commit: hero.base.commit,
  recordedAt: hero.createdAt,
  nodes,
  edges,
  stops: [
    { value: 0.5, labels: Object.fromEntries(nodes.map((node) => [node.id, 'NO KNOWN PATH'])), distances: {}, invoice: null, proven: 0, routes: 0, suite: null },
    ...stops.map(({ value, report }) => ({
      value,
      labels: Object.fromEntries(report.nodes.filter((node) => ids.has(node.id)).map((node) => [node.id, node.label])),
      invoice: invoice(report),
      proven: report.nodes.filter((node) => node.label === 'PROVEN' && node.layer !== 'test').length,
      routes: report.proofs.filter((proof) => proof.kind === 'route' && proof.label === 'PROVEN').length,
      suite: report.suite,
    })),
  ],
};
writeFileSync('fixtures/landing.json', JSON.stringify(out) + '\n');
console.log(out.stops.map((stop) => `${stop.value}: ${stop.proven} proven`).join(', '));
