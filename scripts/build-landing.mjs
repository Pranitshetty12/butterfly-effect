// Condenses the recorded engine output behind the landing page slider. Adds nothing of its own.
import { readFileSync, writeFileSync } from 'node:fs';
import { expandReport } from '../packages/runner/src/compact.ts';
import { findingsOf } from '../packages/web/src/lib/findings.ts';

const read = (id) => expandReport(JSON.parse(readFileSync(`fixtures/recorded/${id}.json`, 'utf8')));
const stops = [
  { value: 0.499, id: 'landing-0.499' },
  { value: 0.495, id: 'landing-0.495' },
  { value: 0.49, id: 'landing-0.49' },
].map((stop) => ({ ...stop, report: read(stop.id) }));
const hero = stops.at(-1).report;
const heroFindings = findingsOf(hero);
// With nothing changed, every area is as it was.
const still = { ...heroFindings, tone: 'calm', rules: [], stored: [], areas: heroFindings.areas.map((area) => ({ ...area, status: 'checked', requests: [], via: [] })) };
const invoice = (report) => {
  const proof = report.proofs.find((item) => item.target === 'route:GET /api/orders/:id/invoice');
  if (proof?.example?.kind !== 'scenario' || proof.example.step === null) return null;
  const { example } = proof;
  return { steps: example.scenario.steps, old: example.old[example.step].body, new: example.new[example.step].body, repeats: proof.reproduction.differed };
};
const out = {
  commit: hero.base.commit,
  recordedAt: hero.createdAt,
  stops: [
    { value: 0.5, found: still, invoice: null, proven: 0, routes: 0, suite: null },
    ...stops.map(({ value, report }) => ({
      value,
      // Areas stay in one order, so dragging never moves a row.
      found: { ...findingsOf(report), areas: heroFindings.areas.map((area) => findingsOf(report).areas.find((other) => other.id === area.id)) },
      invoice: invoice(report),
      proven: report.nodes.filter((node) => node.label === 'PROVEN' && node.layer !== 'test').length,
      routes: report.proofs.filter((proof) => proof.kind === 'route' && proof.label === 'PROVEN').length,
      suite: report.suite,
    })),
  ],
};
writeFileSync('fixtures/landing.json', JSON.stringify(out) + '\n');
console.log(out.stops.map((stop) => `${stop.value}: ${stop.proven} proven`).join(', '));
