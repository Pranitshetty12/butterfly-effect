import ts from 'typescript';
import { collectDeclarations, isFunctionLike, lineOf } from './declarations.ts';
import type { Declaration } from './declarations.ts';
import { dynamicSyntax } from './dynamic.ts';
import { isErased } from './fingerprint.ts';
import { parsePrismaSchema } from './prisma-schema.ts';
import type { SchemaModel } from './prisma-schema.ts';
import { createProgram } from './program.ts';
import { isTestFile } from './project.ts';
import type { Project } from './project.ts';
import { queryCall, rawQuery } from './queries.ts';
import { HTTP_METHODS, bestMatches, importsFastify, isHookCall, registerCall, routeCall, urlPattern } from './routes.ts';
import type { BlindSpotKind, Confidence, EdgeKind, Graph, GraphEdge, GraphNode, Layer, NodeKind } from './types.ts';

/** A piece of code that is compared and tracked on its own. */
export interface Unit {
  id: string;
  kind: NodeKind;
  name: string;
  file: string;
  line: number;
  roots: ts.Node[];
  exported: boolean;
}

export interface RouteInfo {
  id: string;
  method: string;
  path: string;
}

export interface Analysis {
  project: Project;
  graph: Graph;
  units: Map<string, Unit>;
  unitNodes: Set<ts.Node>;
  routes: RouteInfo[];
  models: Map<string, SchemaModel>;
  checker: ts.TypeChecker;
  declarations: Map<ts.Node, Declaration>;
}

const GENERATED = /(^|\/)generated(\/|$)/;
const ASSET = /\.(css|scss|svg|png|jpe?g|gif|webp|woff2?|json|txt|md)(\?.*)?$/;

export function analyze(project: Project): Analysis {
  const { program, sources } = createProgram(project);
  const checker = program.getTypeChecker();
  const graph: Graph = { nodes: new Map(), edges: [], blindSpots: [] };
  const units = new Map<string, Unit>();
  const unitNodes = new Set<ts.Node>();
  const declarations = new Map<ts.Node, Declaration>();
  const routes: RouteInfo[] = [];
  const edgeKeys = new Set<string>();

  const addNode = (node: Omit<GraphNode, 'side'>): void => {
    if (!graph.nodes.has(node.id)) graph.nodes.set(node.id, { ...node, side: 'both' });
  };
  const addEdge = (
    from: string | null,
    to: string | null,
    kind: EdgeKind,
    file: string,
    line: number,
    reason: string,
    confidence: Confidence = 'certain',
    passthrough?: boolean,
  ): void => {
    if (!from || !to || from === to || !graph.nodes.has(from) || !graph.nodes.has(to)) return;
    const key = `${from}|${to}|${kind}`;
    if (edgeKeys.has(key)) {
      // One call that computes an argument is enough for data to flow.
      if (passthrough === false) {
        const existing = graph.edges.find((edge) => edge.from === from && edge.to === to && edge.kind === kind);
        if (existing?.passthrough) Object.assign(existing, { passthrough: false, line, reason });
      }
      return;
    }
    edgeKeys.add(key);
    graph.edges.push({ from, to, kind, file, line, reason, confidence, origin: 'inferred', ...(passthrough === undefined ? {} : { passthrough }) } satisfies GraphEdge);
  };
  const blind = (kind: BlindSpotKind, owner: string | null, file: string, line: number, detail: string): void => {
    graph.blindSpots.push({ kind, owner, file, line, detail });
  };

  // Symbols
  for (const [file, source] of sources) {
    const testing = isTestFile(project, file);
    for (const declaration of collectDeclarations(source, file)) {
      if (graph.nodes.has(declaration.id)) continue;
      const layer: Layer = testing ? 'test' : declaration.layer;
      declarations.set(declaration.node, declaration);
      unitNodes.add(declaration.node);
      const { id, kind, name, line, endLine, exported } = declaration;
      addNode({ id, kind, layer, name, file, line, endLine, exported });
      const roots = kind === 'module' ? looseStatements(source) : [declaration.node];
      units.set(id, { id, kind, name, file, line, roots, exported });
    }
  }

  // Tables and columns
  let models = new Map<string, SchemaModel>();
  const schemaFile = project.config.prisma?.schema ?? [...project.files.keys()].find((path) => path.endsWith('.prisma'));
  const schemaText = schemaFile ? project.files.get(schemaFile) : undefined;
  if (schemaFile && schemaText !== undefined) {
    models = parsePrismaSchema(schemaText);
    for (const model of models.values()) {
      const table = `table:${model.name}`;
      addNode({ id: table, kind: 'table', layer: 'data', name: model.name, file: schemaFile, line: model.line, endLine: model.endLine, exported: false });
      for (const field of model.fields.values()) {
        if (field.relation) continue;
        const id = `column:${model.name}.${field.name}`;
        addNode({ id, kind: 'column', layer: 'data', name: `${model.name}.${field.name}`, file: schemaFile, line: field.line, endLine: field.line, exported: false });
        addEdge(id, table, 'contains', schemaFile, field.line, `${field.name} is a column of ${model.name}`);
      }
    }
  }

  const resolve = (node: ts.Node): Declaration | null => {
    let symbol = checker.getSymbolAtLocation(node);
    if (symbol && symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol);
    for (const item of symbol?.declarations ?? []) {
      const found = declarations.get(item) ?? (ts.isExportAssignment(item) ? declarations.get(item) : undefined);
      if (found) return found;
      if (ts.isBindingElement(item)) {
        let parent: ts.Node = item;
        while (parent && !ts.isVariableDeclaration(parent)) parent = parent.parent;
        const bound = parent && declarations.get(parent);
        if (bound) return bound;
      }
    }
    return null;
  };

  // Classes and object literals that stand behind an interface method
  const implementers = new Map<ts.Node, Declaration[]>();
  const implement = (interfaceNode: ts.Node | undefined, declaration: Declaration): void => {
    if (interfaceNode) implementers.set(interfaceNode, [...(implementers.get(interfaceNode) ?? []), declaration]);
  };
  for (const declaration of declarations.values()) {
    if (ts.isClassDeclaration(declaration.node)) {
      for (const clause of declaration.node.heritageClauses ?? []) {
        for (const type of clause.types) {
          for (const property of checker.getTypeAtLocation(type).getProperties()) {
            const member = declaration.node.members.find((item) => item.name?.getText() === property.name);
            const method = (member && declarations.get(member)) ?? (member ? declaration : undefined);
            if (method) for (const item of property.declarations ?? []) if (item !== member) implement(item, method);
          }
        }
      }
    } else if (ts.isVariableDeclaration(declaration.node) && declaration.node.type && declaration.node.initializer && ts.isObjectLiteralExpression(declaration.node.initializer)) {
      for (const property of checker.getTypeAtLocation(declaration.node.type).getProperties()) {
        for (const item of property.declarations ?? []) implement(item, declaration);
      }
    }
  }

  // Route prefixes
  const prefixes = new Map<string, Set<string>>();
  const scan = (node: ts.Node, visit: (node: ts.Node) => void): void => {
    visit(node);
    ts.forEachChild(node, (child) => scan(child, visit));
  };
  for (const source of sources.values()) {
    if (!importsFastify(source)) continue;
    scan(source, (node) => {
      const call = registerCall(node);
      if (!call) return;
      const target = resolve(call.plugin);
      if (target) prefixes.set(target.id, (prefixes.get(target.id) ?? new Set()).add(call.prefix));
    });
  }

  interface PendingRequest {
    owner: string;
    url: string;
    methods: Set<string>;
    file: string;
    line: number;
  }
  const requests: PendingRequest[] = [];
  const hookIds: string[] = [];
  const testIds = new Map<string, string[]>();

  for (const [file, source] of sources) {
    const fastify = importsFastify(source);
    const testing = isTestFile(project, file);
    const moduleId = graph.nodes.has(`${file}#(module)`) ? `${file}#(module)` : null;
    const at = (node: ts.Node): number => lineOf(source, node);

    for (const statement of source.statements) {
      if (!ts.isImportDeclaration(statement) && !ts.isExportDeclaration(statement)) continue;
      if (!statement.moduleSpecifier || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
      const specifier = statement.moduleSpecifier.text;
      if (!specifier.startsWith('.')) continue;
      const resolved = checker.getSymbolAtLocation(statement.moduleSpecifier);
      if (!resolved) {
        if (!GENERATED.test(specifier) && !ASSET.test(specifier)) {
          blind('unresolved-import', null, file, at(statement), `cannot resolve ${specifier}`);
        }
      } else if (ts.isImportDeclaration(statement) && !statement.importClause) {
        const imported = resolved.declarations?.find(ts.isSourceFile);
        const importedDeclaration = imported && declarations.get(imported);
        if (importedDeclaration) addEdge(importedDeclaration.id, moduleId, 'references', file, at(statement), `imports ${specifier} for its side effects`);
      }
    }

    const visit = (node: ts.Node, owner: string | null, describes: string[]): void => {
      const declaration = declarations.get(node);
      let current = owner;
      if (declaration && declaration.kind !== 'module') {
        current = declaration.id;
        if (declaration.kind === 'type') return;
      }
      if (isErased(node)) return;
      if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return;

      const surprise = dynamicSyntax(node, checker);
      if (surprise) blind(surprise.kind, current, file, at(node), surprise.detail);

      const raw = rawQuery(node, models);
      if (raw) {
        blind('raw-sql', current, file, at(node), `raw SQL${raw.length ? ` mentioning ${raw.join(', ')}` : ''}`);
        for (const table of raw) {
          addEdge(`table:${table}`, current, 'reads', file, at(node), `raw SQL mentions ${table}`, 'guess');
          addEdge(current, `table:${table}`, 'writes', file, at(node), `raw SQL mentions ${table}`, 'guess');
        }
      }

      if (fastify && !testing) {
        const call = routeCall(node);
        if (call && ts.isCallExpression(node)) {
          if (call.path === null) {
            blind('dynamic-route', current, file, at(node), 'route path is computed at run time');
          } else {
            const holder = enclosingDeclaration(node);
            for (const prefix of (holder && prefixes.get(holder.id)) ?? ['']) {
              const path = (prefix + call.path).replace(/(.)\/$/, '$1');
              const id = `route:${call.method} ${path}`;
              addNode({ id, kind: 'route', layer: 'api', name: `${call.method} ${path}`, file, line: at(node), endLine: source.getLineAndCharacterOfPosition(node.end).line + 1, exported: false });
              routes.push({ id, method: call.method, path });
              units.set(id, { id, kind: 'route', name: `${call.method} ${path}`, file, line: at(node), roots: [node], exported: false });
              addEdge(current, id, 'registers', file, at(node), `${holder?.name ?? 'module'} registers ${call.method} ${path}`);
              for (const handler of call.handlers) {
                const target = resolve(handler);
                if (target) addEdge(target.id, id, 'handles', file, at(handler), `${target.name} handles ${call.method} ${path}`);
                else visit(handler, id, describes);
              }
            }
            unitNodes.add(node);
            visit(node.expression, current, describes);
            return;
          }
        }
        if (isHookCall(node)) {
          const name = (node.expression as ts.PropertyAccessExpression).name.text;
          const label = node.arguments[0] && ts.isStringLiteral(node.arguments[0]) ? `${name}(${node.arguments[0].text})` : name;
          const id = `hook:${file}#${label}~${hookIds.filter((item) => item.startsWith(`hook:${file}#${label}~`)).length}`;
          hookIds.push(id);
          addNode({ id, kind: 'hook', layer: 'api', name: label, file, line: at(node), endLine: source.getLineAndCharacterOfPosition(node.end).line + 1, exported: false });
          units.set(id, { id, kind: 'hook', name: label, file, line: at(node), roots: [node], exported: false });
          unitNodes.add(node);
          addEdge(current, id, 'registers', file, at(node), `registers ${label}`);
          for (const argument of node.arguments) {
            const target = isFunctionLike(argument) ? null : resolve(argument);
            if (target) addEdge(target.id, id, 'handles', file, at(argument), `${target.name} runs in ${label}`);
            else visit(argument, id, describes);
          }
          return;
        }
      }

      if (testing && ts.isCallExpression(node)) {
        const name = testName(node);
        if (name) {
          if (name.kind === 'describe') {
            for (const argument of node.arguments) visit(argument, current, [...describes, name.text]);
            return;
          }
          const id = `test:${file} > ${[...describes, name.text].join(' > ')}`;
          addNode({ id, kind: 'test', layer: 'test', name: [...describes, name.text].join(' › '), file, line: at(node), endLine: source.getLineAndCharacterOfPosition(node.end).line + 1, exported: false });
          testIds.set(file, [...(testIds.get(file) ?? []), id]);
          for (const argument of node.arguments) visit(argument, id, describes);
          return;
        }
      }

      if (ts.isCallExpression(node)) {
        const query = queryCall(node, models);
        if (query) {
          for (const access of query.accesses) {
            const target = access.column ? `column:${access.table}.${access.column}` : `table:${access.table}`;
            const reason = `${query.model}.${query.operation} ${access.mode}s ${access.column ? `${access.table}.${access.column}` : access.table}`;
            if (access.mode === 'read') addEdge(target, current, 'reads', file, at(node), reason);
            else addEdge(current, target, 'writes', file, at(node), reason);
          }
        }
        if (current) collectRequest(node, current);
        const callee = node.expression;
        if (ts.isPropertyAccessExpression(callee)) dispatch(callee.name, current);
      }

      if (ts.isBinaryExpression(node) && node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment && node.operatorToken.kind <= ts.SyntaxKind.LastAssignment) {
        let target: ts.Expression = node.left;
        while (ts.isPropertyAccessExpression(target) || ts.isElementAccessExpression(target)) target = target.expression;
        const state = ts.isIdentifier(target) ? resolve(target) : null;
        if (state && state.kind === 'constant') addEdge(current, state.id, 'writes', file, at(node), `assigns to ${state.name}`);
      }

      if (ts.isShorthandPropertyAssignment(node)) {
        const symbol = checker.getShorthandAssignmentValueSymbol(node);
        const target = symbol?.flags && symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
        for (const item of target?.declarations ?? []) {
          const found = declarations.get(item);
          if (found) addEdge(found.id, current, 'references', file, at(node), `uses ${found.name}`, 'likely');
        }
      } else if (ts.isIdentifier(node) && !isDeclarationName(node)) {
        const target = resolve(node);
        if (target && target.kind !== 'type' && !isPlainWrite(node)) link(node, target, current);
      }
      ts.forEachChild(node, (child) => visit(child, current, describes));
    };

    const link = (node: ts.Identifier, target: Declaration, owner: string | null): void => {
      let parent: ts.Node = node.parent;
      let inner: ts.Node = node;
      if (ts.isPropertyAccessExpression(parent) && parent.name === node) {
        inner = parent;
        parent = parent.parent;
      }
      if ((ts.isJsxOpeningElement(parent) || ts.isJsxSelfClosingElement(parent)) && parent.tagName === inner) {
        addEdge(target.id, owner, 'renders', file, at(node), `renders <${target.name}>`);
        if (parent.attributes.properties.length > 0) {
          addEdge(owner, target.id, 'passes', file, at(node), `passes props to <${target.name}>`, 'certain', false);
        }
      } else if ((ts.isCallExpression(parent) || ts.isNewExpression(parent)) && parent.expression === inner) {
        addEdge(target.id, owner, 'calls', file, at(node), `calls ${target.name}`);
        const values = [...(parent.arguments ?? [])];
        if (values.length > 0) {
          const passthrough = values.every((value) => isPassthrough(value, checker));
          addEdge(owner, target.id, 'passes', file, at(node), `passes arguments to ${target.name}`, 'certain', passthrough);
        }
      } else if (ts.isHeritageClause(parent) || ts.isExpressionWithTypeArguments(parent)) {
        addEdge(target.id, owner, 'extends', file, at(node), `extends ${target.name}`);
      } else {
        const isFunction = target.kind === 'function' || target.kind === 'method' || target.kind === 'component';
        addEdge(target.id, owner, 'references', file, at(node), isFunction ? `passes ${target.name} as a value` : `uses ${target.name}`, isFunction ? 'likely' : 'certain');
      }
    };

    const dispatch = (name: ts.MemberName, owner: string | null): void => {
      const symbol = checker.getSymbolAtLocation(name);
      for (const item of symbol?.declarations ?? []) {
        for (const target of implementers.get(item) ?? []) {
          addEdge(target.id, owner, 'dispatches', file, at(name), `may call ${target.name} through ${symbol!.name}`, 'likely');
        }
      }
    };

    const collectRequest = (node: ts.CallExpression, owner: string): void => {
      const url = node.arguments.map(urlPattern).find((value) => value !== null) ?? objectUrl(node);
      if (!url) return;
      const methods = new Set<string>();
      for (const argument of node.arguments) {
        if (ts.isStringLiteralLike(argument) && HTTP_METHODS.has(argument.text.toLowerCase())) methods.add(argument.text.toUpperCase());
        if (ts.isObjectLiteralExpression(argument)) {
          for (const item of argument.properties) {
            if (ts.isPropertyAssignment(item) && item.name.getText() === 'method' && ts.isStringLiteralLike(item.initializer)) methods.add(item.initializer.text.toUpperCase());
          }
        }
      }
      const callee = node.expression;
      if (methods.size === 0 && ts.isPropertyAccessExpression(callee) && HTTP_METHODS.has(callee.name.text)) methods.add(callee.name.text.toUpperCase());
      if (methods.size === 0 && ts.isIdentifier(callee) && callee.text === 'fetch') methods.add('GET');
      requests.push({ owner, url, methods, file, line: at(node) });
    };

    const enclosingDeclaration = (node: ts.Node): Declaration | null => {
      for (let parent = node.parent; parent; parent = parent.parent) {
        const found = declarations.get(parent);
        if (found && found.kind !== 'module') return found;
      }
      return null;
    };

    ts.forEachChild(source, (child) => visit(child, moduleId, []));
  }

  for (const request of requests) {
    const candidates = routes.filter((route) => request.methods.size === 0 || request.methods.has(route.method) || route.method === 'ANY');
    const owner = graph.nodes.get(request.owner);
    if (!owner || owner.kind === 'route') continue;
    for (const route of bestMatches(candidates, request.url)) {
      addEdge(
        route.id,
        request.owner,
        owner.layer === 'test' ? 'exercises' : 'requests',
        request.file,
        request.line,
        `${owner.name} requests ${route.method} ${route.path}`,
        request.methods.size > 0 ? 'certain' : 'likely',
      );
    }
  }

  for (const hook of hookIds) {
    const node = graph.nodes.get(hook)!;
    for (const route of routes) addEdge(hook, route.id, 'hooks', node.file!, node.line!, `${node.name} runs for every route`, 'likely');
  }

  for (const [file, ids] of testIds) {
    for (const id of ids) addEdge(`${file}#(module)`, id, 'exercises', file, graph.nodes.get(id)!.line!, 'shared setup in the same file', 'likely');
  }

  const features = project.config.features.map((feature) => ({ name: feature.name, components: [...feature.components] }));
  for (const declaration of declarations.values()) {
    if (!declaration.feature) continue;
    const existing = features.find((feature) => feature.name === declaration.feature);
    if (existing) existing.components.push(declaration.name);
    else features.push({ name: declaration.feature, components: [declaration.name] });
  }
  for (const feature of features) {
    const id = `feature:${feature.name}`;
    addNode({ id, kind: 'feature', layer: 'feature', name: feature.name, file: null, line: null, endLine: null, exported: false });
    for (const declaration of declarations.values()) {
      if (feature.components.includes(declaration.name)) {
        addEdge(declaration.id, id, 'delivers', declaration.file, declaration.line, `${declaration.name} is part of ${feature.name}`);
      }
    }
    for (const route of routes) {
      if (feature.components.includes(`${route.method} ${route.path}`)) {
        const node = graph.nodes.get(route.id)!;
        addEdge(route.id, id, 'delivers', node.file!, node.line!, `${route.method} ${route.path} is part of ${feature.name}`);
      }
    }
  }

  for (const item of project.skipped) blind(item.kind, null, item.path, 1, item.detail);
  return { project, graph, units, unitNodes, routes, models, checker, declarations };
}

function looseStatements(source: ts.SourceFile): ts.Node[] {
  return source.statements.filter(
    (item) =>
      !ts.isImportDeclaration(item) &&
      !ts.isExportDeclaration(item) &&
      !ts.isFunctionDeclaration(item) &&
      !ts.isClassDeclaration(item) &&
      !ts.isInterfaceDeclaration(item) &&
      !ts.isTypeAliasDeclaration(item) &&
      !ts.isEnumDeclaration(item) &&
      !ts.isVariableStatement(item) &&
      !ts.isModuleDeclaration(item),
  );
}

/** `x = ...` writes x without reading it. */
function isPlainWrite(node: ts.Identifier): boolean {
  const parent = node.parent;
  return ts.isBinaryExpression(parent) && parent.left === node && parent.operatorToken.kind === ts.SyntaxKind.EqualsToken;
}

/** Literals, and values read straight off a parameter, carry nothing the caller computed. */
function isPassthrough(value: ts.Expression, checker: ts.TypeChecker): boolean {
  let node: ts.Expression = value;
  while (ts.isPropertyAccessExpression(node) || ts.isNonNullExpression(node) || ts.isAsExpression(node) || ts.isParenthesizedExpression(node)) node = node.expression;
  if (ts.isLiteralExpression(node) || node.kind === ts.SyntaxKind.NullKeyword || node.kind === ts.SyntaxKind.TrueKeyword || node.kind === ts.SyntaxKind.FalseKeyword) return true;
  if (!ts.isIdentifier(node)) return false;
  const declaration = checker.getSymbolAtLocation(node)?.valueDeclaration;
  return node.text === 'undefined' || (declaration !== undefined && ts.isParameter(declaration));
}

function isDeclarationName(node: ts.Identifier): boolean {
  const parent = node.parent;
  if (ts.isPropertyAssignment(parent) || ts.isMethodSignature(parent) || ts.isPropertySignature(parent)) return parent.name === node;
  if (ts.isJsxAttribute(parent)) return parent.name === node;
  return (
    (ts.isVariableDeclaration(parent) || ts.isFunctionDeclaration(parent) || ts.isClassDeclaration(parent) || ts.isParameter(parent) || ts.isMethodDeclaration(parent) || ts.isEnumDeclaration(parent) || ts.isPropertyDeclaration(parent)) &&
    parent.name === node
  );
}

function testName(node: ts.CallExpression): { kind: 'describe' | 'test'; text: string } | null {
  let callee: ts.Expression = node.expression;
  while (ts.isPropertyAccessExpression(callee) || ts.isCallExpression(callee)) callee = callee.expression;
  if (!ts.isIdentifier(callee)) return null;
  const kind = callee.text === 'describe' ? 'describe' : callee.text === 'test' || callee.text === 'it' ? 'test' : null;
  const first = node.arguments[0];
  if (!kind || !first || !ts.isStringLiteralLike(first) || !node.arguments.some(isFunctionLike)) return null;
  return { kind, text: first.text };
}

/** `app.inject({ method, url })` style requests. */
function objectUrl(node: ts.CallExpression): string | null {
  for (const argument of node.arguments) {
    if (!ts.isObjectLiteralExpression(argument)) continue;
    for (const item of argument.properties) {
      if (ts.isPropertyAssignment(item) && ['url', 'path'].includes(item.name.getText())) return urlPattern(item.initializer);
    }
  }
  return null;
}
