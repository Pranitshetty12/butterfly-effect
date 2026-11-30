import ts from 'typescript';
import type { BlindSpotKind } from './types.ts';

/** Syntax whose target cannot be known without running it. */
export function dynamicSyntax(node: ts.Node, checker: ts.TypeChecker): { kind: BlindSpotKind; detail: string } | null {
  if (ts.isNewExpression(node) && node.expression.getText() === 'Function') return { kind: 'eval', detail: 'new Function(...)' };
  if (ts.isDecorator(node)) return { kind: 'reflection', detail: 'decorator' };
  if (!ts.isCallExpression(node)) return null;
  let callee: ts.Expression = node.expression;
  while (ts.isNonNullExpression(callee) || ts.isParenthesizedExpression(callee)) callee = callee.expression;
  if (callee.kind === ts.SyntaxKind.ImportKeyword) {
    const target = node.arguments[0];
    return target && ts.isStringLiteralLike(target) ? null : { kind: 'dynamic-import', detail: 'import() of a computed path' };
  }
  if (ts.isIdentifier(callee)) {
    if (callee.text === 'eval') return { kind: 'eval', detail: 'eval(...)' };
    if (callee.text === 'Function') return { kind: 'eval', detail: 'Function(...)' };
    if (callee.text === 'require' && !(node.arguments[0] && ts.isStringLiteralLike(node.arguments[0]))) {
      return { kind: 'dynamic-import', detail: 'require() of a computed path' };
    }
  }
  if (ts.isPropertyAccessExpression(callee)) {
    const receiver = callee.expression.getText();
    if (receiver === 'Reflect') return { kind: 'reflection', detail: `Reflect.${callee.name.text}(...)` };
    let inner: ts.Expression = callee.expression;
    while (ts.isParenthesizedExpression(inner)) inner = inner.expression;
    if (ts.isAsExpression(inner) && inner.type.kind === ts.SyntaxKind.AnyKeyword) {
      return { kind: 'dynamic-call', detail: `call through any: ${callee.getText().slice(0, 60)}` };
    }
  }
  if (ts.isElementAccessExpression(callee)) {
    const index = callee.argumentExpression;
    if (ts.isStringLiteralLike(index) || ts.isNumericLiteral(index)) return null;
    // A lookup in a known constant table is already covered by the reference to that table.
    const type = checker.getTypeAtLocation(callee.expression);
    const symbol = checker.getSymbolAtLocation(callee.expression);
    const declaration = symbol?.valueDeclaration;
    const known =
      declaration &&
      ts.isVariableDeclaration(declaration) &&
      declaration.initializer &&
      (ts.isObjectLiteralExpression(declaration.initializer) || ts.isArrayLiteralExpression(declaration.initializer));
    if (known || checker.isArrayType(type)) return null;
    return { kind: 'dynamic-call', detail: `computed call: ${callee.getText().slice(0, 60)}` };
  }
  return null;
}
