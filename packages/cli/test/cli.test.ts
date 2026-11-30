import { describe, expect, test } from 'vitest';
import { escapeHtml, htmlReport } from '@butterfly/runner';
import type { Report } from '@butterfly/runner';
import { exitCode } from '../src/main.ts';
import { parse } from '../src/args.ts';
import { markdownCode, markdownSummary, printable, textReport } from '../src/text.ts';

const EVIL = '<img src=x onerror=alert(1)>"\'`|</script>\u001b[2J‮';

function report(label: Report['nodes'][number]['label']): Report {
  return {
    version: 1, project: EVIL, base: { rev: EVIL, commit: 'a'.repeat(40) }, head: { rev: 'b', commit: 'b'.repeat(40) },
    createdAt: '', mode: 'static', proofs: [], tests: [], testCount: 0, suite: null, timings: [], sources: {}, blindSpots: [],
    runtime: { status: 'skipped', detail: EVIL, observedEdges: 0 }, sandbox: { status: 'skipped', detail: EVIL },
    changes: [{ id: EVIL, kind: 'modified', nodeKind: 'function', name: EVIL, file: EVIL, line: 1, typeOnly: false, literals: [{ before: EVIL, after: EVIL }], before: EVIL, after: EVIL }],
    nodes: [{ id: EVIL, kind: 'function', layer: 'code', name: EVIL, file: EVIL, line: 1, endLine: 1, exported: true, side: 'both', label, reason: EVIL, distance: 0, path: [], source: null, proof: null, executed: false }],
    edges: [],
  };
}

describe('arguments', () => {
  test('reads the documented options', () => {
    expect(parse(['analyze', 'main', 'feat', '--static', '--project', './app/', '--fail-on', 'never'])).toMatchObject({ base: 'main', head: 'feat', staticOnly: true, project: 'app', failOn: 'never' });
  });
  test.each([[[]], [['analyze', 'a']], [['push', 'a', 'b']], [['analyze', 'a', 'b', '--nope']], [['analyze', 'a', 'b', '--fail-on', 'x']], [['analyze', 'a', 'b', '--project', '../x']]])('refuses %j', (argv) => {
    expect(() => parse(argv)).toThrow();
  });
});

describe('exit codes', () => {
  test.each([
    ['PROVEN', 'proven', 1], ['PROVEN', 'never', 0], ['POSSIBLE', 'unknown', 0], ['UNSTABLE', 'proven', 0], ['UNSTABLE', 'unstable', 1], ['UNKNOWN', 'unstable', 0], ['UNKNOWN', 'unknown', 1], ['NO KNOWN PATH', 'unknown', 0],
  ] as const)('%s with --fail-on %s is %i', (label, failOn, code) => {
    expect(exitCode(report(label), failOn)).toBe(code);
  });
});

describe('hostile repository text', () => {
  test('cannot become HTML', () => {
    const html = htmlReport(report('PROVEN'));
    expect(html).not.toContain('<img');
    expect(html).not.toContain('</script');
    expect(html).toContain("default-src 'none'");
    expect(escapeHtml('<&"\'`>')).toBe('&#60;&#38;&#34;&#39;&#96;&#62;');
  });
  test('cannot control the terminal', () => {
    expect(textReport(report('PROVEN'))).not.toMatch(/[\u001b‮]/);
    expect(printable('a\u001bb')).toBe('a\\u001bb');
  });
  test('cannot break out of a job summary', () => {
    expect(markdownSummary(report('PROVEN'))).not.toMatch(/<img|\u001b/);
    expect(markdownCode('a`b|<c>')).toBe("`a'b/‹c›`");
  });
});
