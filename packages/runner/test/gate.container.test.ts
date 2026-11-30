import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { beforeAll, describe, expect, test } from 'vitest';
import { analyzeChange } from '../src/index.ts';
import type { Report } from '../src/index.ts';

const REPO = '.butterfly/gate-repo';
const OUT = '.butterfly/reports';

async function analyze(head: string): Promise<Report> {
  const report = await analyzeChange({ repo: REPO, base: 'main', head, onProgress: (_stage, detail) => console.log(detail) });
  mkdirSync(OUT, { recursive: true });
  writeFileSync(`${OUT}/${head}.json`, JSON.stringify(report));
  console.log(head, report.sandbox.detail, JSON.stringify(report.timings));
  return report;
}

beforeAll(() => {
  execFileSync(process.execPath, ['scripts/demo-repo.mjs', REPO], { stdio: 'inherit' });
});

describe('the hero change', () => {
  let report: Report;
  beforeAll(async () => {
    report = await analyze('currency-rounding');
  });

  test('both controls agree everywhere', () => {
    expect(report.sandbox.status).toBe('used');
    const controls = report.proofs.filter((proof) => proof.controls);
    expect(controls.length).toBeGreaterThan(10);
    expect(controls.filter((proof) => !proof.controls!.old.agreed || !proof.controls!.new.agreed)).toEqual([]);
  });

  test('the rounding function is proven, five times out of five', () => {
    const proof = report.proofs.find((item) => item.target === 'src/domain/money.ts#roundCents')!;
    expect(proof.label).toBe('PROVEN');
    expect(proof.reproduction).toMatchObject({ attempts: 5, differed: 5 });
    expect(proof.example?.kind === 'function' && proof.example.argsText).toBe('roundCents(0.5)');
  });

  test('an invoice changes, in the response and in the database', () => {
    const route = report.proofs.find((item) => item.target === 'route:POST /api/orders')!;
    expect(route.label).toBe('PROVEN');
    expect(route.example?.kind === 'scenario' && route.example.database.map((row) => row.table)).toContain('Invoice');
    const invoice = report.proofs.find((item) => item.target === 'route:GET /api/orders/:id/invoice')!;
    expect(invoice.label).toBe('PROVEN');
    expect(invoice.reproduction).toMatchObject({ attempts: 5, differed: 5 });
  });

  test('one existing test notices, and it is ranked near the top', () => {
    const caught = 'test:test/money.test.ts > money > takes a portion';
    expect(report.suite).toMatchObject({ total: 34, oldFailed: [], newlyFailed: [caught] });
    expect(report.tests.slice(0, 5).map((item) => item.id)).toContain(caught);
    expect(report.runtime.status).toBe('observed');
    expect(report.edges.filter((edge) => edge.origin === 'observed').length).toBeGreaterThan(100);
    expect(report.tests[0]!.observed).toBe(true);
  });

  test('routes that only share a table are not proven', () => {
    const products = report.nodes.find((node) => node.id === 'route:GET /api/products')!;
    expect([products.label, products.reason]).toEqual(['POSSIBLE', expect.any(String)]);
    expect(report.nodes.find((node) => node.id === 'route:GET /api/categories')!.label).toBe('NO KNOWN PATH');
  });

  test('every proven node says how it was proven', () => {
    for (const node of report.nodes.filter((item) => item.label === 'PROVEN')) {
      expect(report.proofs.find((proof) => proof.id === node.proof)?.test).toContain('expect(');
    }
  });
});

describe('a refactor with no behavior change', () => {
  test('is followed but nothing is proven or unstable', async () => {
    const report = await analyze('refactor-only');
    expect(report.sandbox.status).toBe('used');
    expect(report.changes.length).toBe(4);
    expect(report.proofs.filter((proof) => proof.label === 'PROVEN' || proof.label === 'UNSTABLE')).toEqual([]);
    expect(report.proofs.filter((proof) => proof.label === 'POSSIBLE').length).toBeGreaterThan(10);
  });
});
