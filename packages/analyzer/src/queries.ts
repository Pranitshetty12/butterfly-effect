import ts from 'typescript';
import type { SchemaModel } from './prisma-schema.ts';

const READ_OPS = new Set(['findUnique', 'findUniqueOrThrow', 'findFirst', 'findFirstOrThrow', 'findMany', 'count', 'aggregate', 'groupBy']);
const WRITE_OPS = new Set(['create', 'createMany', 'createManyAndReturn', 'update', 'updateMany', 'updateManyAndReturn', 'upsert', 'delete', 'deleteMany']);
const RAW_OPS = new Set(['$queryRaw', '$executeRaw', '$queryRawUnsafe', '$executeRawUnsafe', '$runCommandRaw']);
const WRITE_KEYS = new Set(['data', 'create', 'update', 'createMany', 'upsert', 'set', 'connect', 'connectOrCreate', 'disconnect', 'deleteMany', 'updateMany']);
const READ_KEYS = new Set(['where', 'select', 'include', 'orderBy', 'cursor', 'by', 'distinct', 'omit', '_sum', '_avg', '_min', '_max', '_count', 'having']);

export interface QueryAccess {
  table: string;
  column: string | null;
  mode: 'read' | 'write';
}

export interface QueryCall {
  model: string;
  operation: string;
  /** Null columns mean the whole row. */
  accesses: QueryAccess[];
}

function objectsIn(node: ts.Node): ts.ObjectLiteralExpression[] {
  if (ts.isObjectLiteralExpression(node)) return [node];
  const found: ts.ObjectLiteralExpression[] = [];
  ts.forEachChild(node, (child) => {
    found.push(...objectsIn(child));
  });
  return found;
}

export function queryCall(node: ts.CallExpression, models: Map<string, SchemaModel>): QueryCall | null {
  if (!ts.isPropertyAccessExpression(node.expression)) return null;
  const operation = node.expression.name.text;
  if (!READ_OPS.has(operation) && !WRITE_OPS.has(operation)) return null;
  const receiver = node.expression.expression;
  if (!ts.isPropertyAccessExpression(receiver)) return null;
  const byClient = [...models.values()].find((model) => model.client === receiver.name.text);
  if (!byClient) return null;

  const seen = new Set<string>();
  const accesses: QueryAccess[] = [];
  const touch = (table: string, column: string | null, mode: 'read' | 'write'): void => {
    const key = `${table}.${column}.${mode}`;
    if (!seen.has(key)) {
      seen.add(key);
      accesses.push({ table, column, mode });
    }
  };
  let selected = false;
  const walk = (object: ts.ObjectLiteralExpression, model: SchemaModel, mode: 'read' | 'write', key: string): void => {
    for (const item of object.properties) {
      if (ts.isSpreadAssignment(item)) {
        for (const nested of objectsIn(item.expression)) walk(nested, model, mode, key);
        continue;
      }
      const name = item.name?.getText() ?? '';
      const value = ts.isPropertyAssignment(item) ? item.initializer : undefined;
      const field = model.fields.get(name);
      if (field && !(WRITE_KEYS.has(name) || READ_KEYS.has(name))) {
        if (field.relation) {
          const related = models.get(field.type)!;
          touch(related.name, null, mode);
          if (value) for (const nested of objectsIn(value)) walk(nested, related, mode, name);
        } else {
          if (key === 'select') selected = true;
          touch(model.name, name, mode);
          if (value) for (const nested of objectsIn(value)) walk(nested, model, mode, name);
        }
      } else if (value) {
        const next = WRITE_KEYS.has(name) ? 'write' : READ_KEYS.has(name) ? 'read' : mode;
        for (const nested of objectsIn(value)) walk(nested, model, next, name);
      }
    }
  };
  const argument = node.arguments[0];
  if (argument) for (const object of objectsIn(argument)) walk(object, byClient, READ_OPS.has(operation) ? 'read' : 'read', '');
  if (READ_OPS.has(operation) && !selected) touch(byClient.name, null, 'read');
  if (WRITE_OPS.has(operation)) {
    const explicit = accesses.some((access) => access.table === byClient.name && access.mode === 'write' && access.column);
    if (!explicit || operation.startsWith('create') || operation.startsWith('delete') || operation === 'upsert') touch(byClient.name, null, 'write');
    touch(byClient.name, null, 'read');
  }
  return { model: byClient.name, operation, accesses };
}

/** Raw SQL cannot be followed reliably. Returns the table names it visibly mentions. */
export function rawQuery(node: ts.Node, models: Map<string, SchemaModel>): string[] | null {
  const callee = ts.isTaggedTemplateExpression(node) ? node.tag : ts.isCallExpression(node) ? node.expression : null;
  if (!callee || !ts.isPropertyAccessExpression(callee) || !RAW_OPS.has(callee.name.text)) return null;
  const text = node.getText();
  return [...models.keys()].filter((name) => new RegExp(`\\b${name}\\b`).test(text));
}
