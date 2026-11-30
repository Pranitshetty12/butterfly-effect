import ts from 'typescript';

const TYPE_WRAPPERS = new Set([
  ts.SyntaxKind.AsExpression,
  ts.SyntaxKind.SatisfiesExpression,
  ts.SyntaxKind.NonNullExpression,
  ts.SyntaxKind.TypeAssertionExpression,
]);

/** Syntax that is erased before the code runs. */
export function isErased(node: ts.Node): boolean {
  if (ts.isTypeNode(node) && !ts.isExpressionWithTypeArguments(node)) return true;
  if (ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node) || ts.isTypeParameterDeclaration(node)) return true;
  if (ts.isImportDeclaration(node)) return node.importClause?.phaseModifier === ts.SyntaxKind.TypeKeyword;
  if (ts.isHeritageClause(node)) return node.token === ts.SyntaxKind.ImplementsKeyword;
  switch (node.kind) {
    case ts.SyntaxKind.ReadonlyKeyword:
    case ts.SyntaxKind.PublicKeyword:
    case ts.SyntaxKind.PrivateKeyword:
    case ts.SyntaxKind.ProtectedKeyword:
    case ts.SyntaxKind.AbstractKeyword:
    case ts.SyntaxKind.OverrideKeyword:
    case ts.SyntaxKind.DeclareKeyword:
    case ts.SyntaxKind.QuestionToken:
      return !ts.isConditionalExpression(node.parent);
    case ts.SyntaxKind.ExclamationToken:
      return true;
    default:
      return false;
  }
}

function leaf(node: ts.Node): string | null {
  if (ts.isNumericLiteral(node)) return `n${Number(node.text)}`;
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return `s${JSON.stringify(node.text)}`;
  if (ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) return `t${JSON.stringify(node.text)}`;
  if (ts.isBigIntLiteral(node) || ts.isRegularExpressionLiteral(node) || ts.isIdentifier(node) || ts.isPrivateIdentifier(node)) return node.text;
  if (ts.isJsxText(node)) return `j${JSON.stringify(node.text.replace(/\s+/g, ' ').trim())}`;
  return null;
}

/**
 * A formatting-free form of a syntax tree. Whitespace, comments, quote style,
 * numeric separators, optional parentheses and trailing commas do not affect it.
 */
export function fingerprint(root: ts.Node, runtimeOnly: boolean): string {
  const out: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isJSDoc(node) || node.kind === ts.SyntaxKind.EndOfFileToken) return;
    if (ts.isParenthesizedExpression(node)) return visit(node.expression);
    if (runtimeOnly) {
      if (isErased(node)) return;
      if (TYPE_WRAPPERS.has(node.kind)) return visit((node as ts.AsExpression).expression);
    }
    if (ts.isJsxText(node) && node.text.trim() === '' && node.text.includes('\n')) return;
    const text = leaf(node);
    if (text !== null) {
      out.push(text);
      return;
    }
    out.push(`(${node.kind}`);
    if (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) out.push(`op${node.operator}`);
    if (ts.isVariableDeclarationList(node)) out.push(`f${node.flags & ts.NodeFlags.BlockScoped}`);
    ts.forEachChild(node, visit);
    out.push(')');
  };
  visit(root);
  return out.join(' ');
}

export interface LiteralToken {
  text: string;
  shape: 'number' | 'string' | 'operator' | 'keyword';
}

/** Literals and operators in source order, used to say exactly what moved. */
export function literalTokens(root: ts.Node): LiteralToken[] {
  const out: LiteralToken[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isTypeNode(node) && !ts.isExpressionWithTypeArguments(node)) return;
    if (ts.isNumericLiteral(node)) out.push({ text: node.getText(), shape: 'number' });
    else if (ts.isStringLiteralLike(node)) out.push({ text: node.getText(), shape: 'string' });
    else if (ts.isBinaryExpression(node)) {
      visit(node.left);
      out.push({ text: node.operatorToken.getText(), shape: 'operator' });
      visit(node.right);
      return;
    } else if (node.kind === ts.SyntaxKind.TrueKeyword || node.kind === ts.SyntaxKind.FalseKeyword) {
      out.push({ text: node.getText(), shape: 'keyword' });
    }
    ts.forEachChild(node, visit);
  };
  visit(root);
  return out;
}

export function numericLiterals(root: ts.Node): number[] {
  return literalTokens(root)
    .filter((token) => token.shape === 'number')
    .map((token) => Number(token.text.replaceAll('_', '')))
    .filter((value) => Number.isFinite(value));
}
