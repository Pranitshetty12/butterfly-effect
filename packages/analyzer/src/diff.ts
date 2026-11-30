import ts from 'typescript';
import { fingerprint, literalTokens } from './fingerprint.ts';
import type { Analysis, Unit } from './graph.ts';
import type { Change, LiteralChange } from './types.ts';

const CONFIG = /(^|\/)(package\.json|package-lock\.json|pnpm-lock\.yaml|tsconfig[\w.]*\.json|butterfly\.config\.json)$|\.sql$|\.ya?ml$|\.toml$/;

function targetOf(analysis: Analysis): (node: ts.Identifier) => string | null {
  return (node) => {
    const symbol = analysis.checker.getSymbolAtLocation(node);
    if (!symbol || !(symbol.flags & ts.SymbolFlags.Alias)) return null;
    const aliased = analysis.checker.getAliasedSymbol(symbol);
    for (const item of aliased.declarations ?? []) {
      const declaration = analysis.declarations.get(item);
      if (declaration) return declaration.id;
    }
    // Outside the project: use the module name as written.
    let parent: ts.Node | undefined = symbol.declarations?.[0];
    while (parent && !ts.isImportDeclaration(parent)) parent = parent.parent;
    return parent && ts.isStringLiteral(parent.moduleSpecifier) ? parent.moduleSpecifier.text : null;
  };
}

function print(analysis: Analysis, unit: Unit, runtimeOnly: boolean): string {
  return fingerprint(unit.roots, { runtimeOnly, skip: analysis.unitNodes, target: targetOf(analysis) });
}

function snippet(unit: Unit): string {
  return unit.roots.map((root) => root.getText()).join('\n');
}

function literalChanges(base: Unit, head: Unit): LiteralChange[] {
  const before = literalTokens(base.roots);
  const after = literalTokens(head.roots);
  if (before.length !== after.length) return [];
  const out: LiteralChange[] = [];
  before.forEach((token, i) => {
    const other = after[i]!;
    if (token.text !== other.text && token.shape === other.shape) out.push({ before: token.text, after: other.text });
  });
  return out.slice(0, 20);
}

/** Compares two revisions symbol by symbol. Formatting and comments never show up here. */
export function semanticDiff(base: Analysis, head: Analysis): Change[] {
  const changes: Change[] = [];
  const sameBlob = (file: string): boolean => base.project.blobs.get(file) === head.project.blobs.get(file);
  const ids = new Set([...base.units.keys(), ...head.units.keys()]);
  for (const id of ids) {
    const before = base.units.get(id);
    const after = head.units.get(id);
    const common = (after ?? before)!;
    const shared = { id, nodeKind: common.kind, name: common.name, file: common.file, line: common.line };
    if (before && after) {
      const full = print(base, before, false) !== print(head, after, false);
      if (!full) continue;
      // An untouched file can still differ when an import now resolves elsewhere.
      const runtime = print(base, before, true) !== print(head, after, true);
      if (!runtime && sameBlob(common.file) && common.kind !== 'type') continue;
      changes.push({
        ...shared,
        kind: 'modified',
        typeOnly: !runtime || common.kind === 'type',
        literals: literalChanges(before, after),
        before: snippet(before),
        after: snippet(after),
      });
    } else {
      changes.push({
        ...shared,
        kind: before ? 'removed' : 'added',
        typeOnly: common.kind === 'type',
        literals: [],
        before: before ? snippet(before) : null,
        after: after ? snippet(after) : null,
      });
    }
  }
  changes.push(...schemaChanges(base, head), ...configChanges(base, head));
  return changes.sort((a, b) => (a.file === b.file ? a.line - b.line : a.file < b.file ? -1 : 1));
}

function schemaChanges(base: Analysis, head: Analysis): Change[] {
  const changes: Change[] = [];
  const file = head.project.config.prisma?.schema ?? base.project.config.prisma?.schema ?? 'schema.prisma';
  const add = (id: string, nodeKind: 'table' | 'column', name: string, line: number, before: string | null, after: string | null): void => {
    const kind = before === null ? 'added' : after === null ? 'removed' : 'modified';
    changes.push({ id, kind, nodeKind, name, file, line, typeOnly: false, literals: [], before, after });
  };
  for (const name of new Set([...base.models.keys(), ...head.models.keys()])) {
    const before = base.models.get(name);
    const after = head.models.get(name);
    if (!before || !after) {
      add(`table:${name}`, 'table', name, (after ?? before)!.line, before ? `model ${name}` : null, after ? `model ${name}` : null);
      continue;
    }
    for (const key of new Set([...before.fields.keys(), ...after.fields.keys()])) {
      const a = before.fields.get(key);
      const b = after.fields.get(key);
      if (a?.text === b?.text || (a ?? b)!.relation) continue;
      add(`column:${name}.${key}`, 'column', `${name}.${key}`, (b ?? a)!.line, a?.text ?? null, b?.text ?? null);
    }
  }
  return changes;
}

function configChanges(base: Analysis, head: Analysis): Change[] {
  const changes: Change[] = [];
  for (const file of new Set([...base.project.files.keys(), ...head.project.files.keys()])) {
    if (!CONFIG.test(file)) continue;
    const before = base.project.files.get(file);
    const after = head.project.files.get(file);
    if (before === after) continue;
    if (before !== undefined && after !== undefined && file.endsWith('.json') && sameJson(before, after)) continue;
    const kind = before === undefined ? 'added' : after === undefined ? 'removed' : 'modified';
    changes.push({ id: `config:${file}`, kind, nodeKind: 'config', name: file, file, line: 1, typeOnly: false, literals: [], before: before?.slice(0, 4000) ?? null, after: after?.slice(0, 4000) ?? null });
  }
  return changes;
}

function sameJson(a: string, b: string): boolean {
  try {
    return JSON.stringify(JSON.parse(a)) === JSON.stringify(JSON.parse(b));
  } catch {
    return false;
  }
}

/** Files that changed but that the analyzer cannot read. */
export function unreadableChanges(baseBlobs: Map<string, string>, headBlobs: Map<string, string>): string[] {
  const out: string[] = [];
  for (const path of new Set([...baseBlobs.keys(), ...headBlobs.keys()])) {
    if (baseBlobs.get(path) !== headBlobs.get(path)) out.push(path);
  }
  return out.sort();
}
