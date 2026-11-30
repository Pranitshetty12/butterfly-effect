import ts from 'typescript';
import type { Layer, NodeKind } from './types.ts';

export interface Declaration {
  id: string;
  kind: NodeKind;
  layer: Layer;
  name: string;
  file: string;
  line: number;
  endLine: number;
  exported: boolean;
  node: ts.Node;
  /** JSDoc @feature tag, if any. */
  feature: string | null;
}

export function lineOf(source: ts.SourceFile, node: ts.Node): number {
  return source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
}

function endLineOf(source: ts.SourceFile, node: ts.Node): number {
  return source.getLineAndCharacterOfPosition(node.getEnd()).line + 1;
}

function hasExport(node: ts.Node): boolean {
  return ts.canHaveModifiers(node) && (ts.getModifiers(node) ?? []).some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
}

function containsJsx(node: ts.Node): boolean {
  let found = false;
  const visit = (child: ts.Node): void => {
    if (found) return;
    if (ts.isJsxElement(child) || ts.isJsxSelfClosingElement(child) || ts.isJsxFragment(child)) found = true;
    else ts.forEachChild(child, visit);
  };
  visit(node);
  return found;
}

export function layerOf(file: string, kind: NodeKind): Layer {
  if (kind === 'component') return 'ui';
  if (kind === 'route' || kind === 'hook') return 'api';
  if (/(^|\/)(web|client|ui|components|pages|frontend)\//.test(file) || file.endsWith('.tsx')) return 'ui';
  if (/(^|\/)(services?|server|api|routes?)\//.test(file)) return 'service';
  return 'code';
}

function featureTag(node: ts.Node): string | null {
  for (const tag of ts.getJSDocTags(node)) {
    if (tag.tagName.text === 'feature') {
      const text = ts.getTextOfJSDocComment(tag.comment)?.trim();
      if (text) return text;
    }
  }
  return null;
}

export function isFunctionLike(node: ts.Node | undefined): node is ts.ArrowFunction | ts.FunctionExpression {
  return node !== undefined && (ts.isArrowFunction(node) || ts.isFunctionExpression(node));
}

/** Unwraps `memo(() => ...)` and similar so wrapped functions keep their own kind. */
function functionInitializer(node: ts.Expression | undefined): ts.Node | undefined {
  if (!node) return undefined;
  if (isFunctionLike(node)) return node;
  if (ts.isCallExpression(node) && /(^|\.)(memo|forwardRef)$/.test(node.expression.getText())) {
    return node.arguments.find(isFunctionLike);
  }
  return undefined;
}

/** Every top-level symbol of a file, plus one module entry for loose statements. */
export function collectDeclarations(source: ts.SourceFile, file: string): Declaration[] {
  const found: Declaration[] = [];
  const exportedNames = new Set<string>();
  for (const statement of source.statements) {
    if (ts.isExportDeclaration(statement) && !statement.moduleSpecifier && statement.exportClause && ts.isNamedExports(statement.exportClause)) {
      for (const item of statement.exportClause.elements) exportedNames.add((item.propertyName ?? item.name).text);
    }
  }
  const add = (name: string, kind: NodeKind, node: ts.Node, exported: boolean, tagged: ts.Node = node): void => {
    found.push({
      id: `${file}#${name}`,
      kind,
      layer: layerOf(file, kind),
      name,
      file,
      line: lineOf(source, node),
      endLine: endLineOf(source, node),
      exported: exported || exportedNames.has(name),
      node,
      feature: featureTag(tagged),
    });
  };
  const functionKind = (name: string, node: ts.Node): NodeKind =>
    /^[A-Z]/.test(name) && file.endsWith('x') && containsJsx(node) ? 'component' : 'function';

  let loose = false;
  for (const statement of source.statements) {
    if (ts.isFunctionDeclaration(statement)) {
      const name = statement.name?.text ?? 'default';
      if (statement.body) add(name, functionKind(name, statement), statement, hasExport(statement));
    } else if (ts.isClassDeclaration(statement)) {
      const name = statement.name?.text ?? 'default';
      add(name, 'class', statement, hasExport(statement));
      for (const member of statement.members) {
        if ((ts.isMethodDeclaration(member) || ts.isAccessor(member)) && member.body && member.name) {
          add(`${name}.${member.name.getText(source)}`, 'method', member, hasExport(statement));
        }
      }
    } else if (ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement)) {
      add(statement.name.text, 'type', statement, hasExport(statement));
    } else if (ts.isEnumDeclaration(statement)) {
      add(statement.name.text, 'constant', statement, hasExport(statement));
    } else if (ts.isVariableStatement(statement)) {
      for (const item of statement.declarationList.declarations) {
        const fn = functionInitializer(item.initializer);
        const name = ts.isIdentifier(item.name) ? item.name.text : item.name.getText(source).replace(/\s+/g, ' ').slice(0, 60);
        add(name, fn ? functionKind(name, fn) : 'constant', item, hasExport(statement), statement);
      }
    } else if (ts.isExportAssignment(statement)) {
      const expression = statement.expression;
      if (isFunctionLike(expression)) add('default', functionKind('Default', expression), statement, true);
      else loose = true;
    } else if (!ts.isImportDeclaration(statement) && !ts.isExportDeclaration(statement) && !ts.isModuleDeclaration(statement)) {
      loose = true;
    }
  }
  if (loose) add('(module)', 'module', source, false);
  return found;
}
