import ts from 'typescript';

export const HTTP_METHODS = new Set(['get', 'post', 'put', 'patch', 'delete', 'head', 'options']);
const HOOK_CALLS = new Set(['addHook', 'setErrorHandler', 'setNotFoundHandler', 'addContentTypeParser', 'setValidatorCompiler', 'setSerializerCompiler']);

export function importsFastify(source: ts.SourceFile): boolean {
  return source.statements.some(
    (statement) => ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier) && statement.moduleSpecifier.text === 'fastify',
  );
}

export interface RouteCall {
  method: string;
  /** Null when the path is computed at run time. */
  path: string | null;
  handlers: ts.Expression[];
}

function literalPath(node: ts.Expression | undefined): string | null {
  return node && ts.isStringLiteralLike(node) ? node.text : null;
}

/** Recognises `app.get(path, handler)` and `app.route({ method, url, handler })`. */
export function routeCall(node: ts.Node): RouteCall | null {
  if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return null;
  const name = node.expression.name.text;
  if (HTTP_METHODS.has(name) && node.arguments.length >= 2) {
    const path = literalPath(node.arguments[0]);
    if (path !== null && !path.startsWith('/')) return null;
    return { method: name.toUpperCase(), path, handlers: [...node.arguments.slice(1)] };
  }
  if (name === 'route' && node.arguments.length === 1 && ts.isObjectLiteralExpression(node.arguments[0]!)) {
    const object = node.arguments[0];
    const get = (key: string): ts.Expression | undefined => {
      for (const item of object.properties) {
        if (item.name?.getText() !== key) continue;
        if (ts.isPropertyAssignment(item)) return item.initializer;
        if (ts.isShorthandPropertyAssignment(item)) return item.name;
        if (ts.isMethodDeclaration(item)) return item as unknown as ts.Expression;
      }
      return undefined;
    };
    const method = literalPath(get('method'));
    if (!get('url') && !get('path')) return null;
    const handlers = object.properties.filter((item) => !['method', 'url', 'path'].includes(item.name?.getText() ?? ''));
    return { method: (method ?? 'ANY').toUpperCase(), path: literalPath(get('url') ?? get('path')), handlers: handlers as unknown as ts.Expression[] };
  }
  return null;
}

export function isHookCall(node: ts.Node): node is ts.CallExpression {
  return ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && HOOK_CALLS.has(node.expression.name.text);
}

/** Recognises `app.register(plugin, { prefix: '/x' })`. */
export function registerCall(node: ts.Node): { plugin: ts.Expression; prefix: string } | null {
  if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return null;
  if (node.expression.name.text !== 'register' || node.arguments.length === 0) return null;
  let prefix = '';
  const options = node.arguments[1];
  if (options && ts.isObjectLiteralExpression(options)) {
    for (const item of options.properties) {
      if (ts.isPropertyAssignment(item) && item.name.getText() === 'prefix') prefix = literalPath(item.initializer) ?? '';
    }
  }
  return { plugin: node.arguments[0]!, prefix };
}

/** The URL a string expression stands for, with `:p` for computed segments and without a query. */
export function urlPattern(node: ts.Expression): string | null {
  let text: string;
  if (ts.isStringLiteralLike(node)) text = node.text;
  else if (ts.isTemplateExpression(node)) {
    text = node.head.text;
    for (const span of node.templateSpans) text += `\u0001${span.literal.text}`;
    text = text.replace(/^\u0001(?=\/)/, '');
  } else return null;
  text = text.split(/[?#]/)[0]!.replace(/^https?:\/\/[^/]+/, '');
  if (!text.startsWith('/')) return null;
  return text
    .split('/')
    .map((part) => (part.includes('\u0001') ? ':p' : part))
    .join('/')
    .replace(/(.)\/$/, '$1');
}

export function pathMatches(route: string, url: string): boolean {
  const a = route.split('/');
  const b = url.split('/');
  return a.length === b.length && a.every((part, i) => part === b[i] || part.startsWith(':') || b[i] === ':p');
}

/** Prefers the route with the most literal segments, so /a/b wins over /a/:id. */
export function bestMatches<T extends { path: string }>(routes: readonly T[], url: string): T[] {
  const matches = routes.filter((route) => pathMatches(route.path, url));
  const score = (route: T): number => {
    const parts = url.split('/');
    return route.path.split('/').filter((part, i) => part === parts[i]).length;
  };
  const best = Math.max(-1, ...matches.map(score));
  return matches.filter((route) => score(route) === best);
}
