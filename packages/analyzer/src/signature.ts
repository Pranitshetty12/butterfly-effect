import ts from 'typescript';
import { numericLiterals } from './fingerprint.ts';
import type { Analysis } from './graph.ts';

/** A plain description of a parameter type that inputs can be generated from. */
export type TypeShape =
  | { t: 'number' }
  | { t: 'string' }
  | { t: 'boolean' }
  | { t: 'date' }
  | { t: 'literal'; value: string | number | boolean | null }
  | { t: 'undefined' }
  | { t: 'array'; of: TypeShape }
  | { t: 'tuple'; of: TypeShape[] }
  | { t: 'object'; props: { name: string; shape: TypeShape; optional: boolean }[] }
  | { t: 'record'; of: TypeShape }
  | { t: 'union'; of: TypeShape[] };

export interface FunctionTarget {
  id: string;
  file: string;
  exportName: string;
  params: { name: string; shape: TypeShape; optional: boolean }[];
  /** Numbers near which behavior is likely to change. */
  interesting: number[];
  words: string[];
}

export type Support = { ok: true; target: FunctionTarget } | { ok: false; reason: string };

class Unsupported extends Error {}

function shapeOf(checker: ts.TypeChecker, type: ts.Type, at: ts.Node, depth: number): TypeShape {
  if (depth > 6) throw new Unsupported('type is nested too deeply');
  const f = type.flags;
  if (f & ts.TypeFlags.TypeParameter) {
    const constraint = checker.getBaseConstraintOfType(type);
    if (!constraint || constraint.flags & ts.TypeFlags.Unknown) throw new Unsupported('unconstrained type parameter');
    return shapeOf(checker, constraint, at, depth + 1);
  }
  if (f & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) throw new Unsupported('parameter type is any, unknown or external');
  if (f & ts.TypeFlags.BooleanLiteral) return { t: 'literal', value: checker.typeToString(type) === 'true' };
  if (f & ts.TypeFlags.Boolean) return { t: 'boolean' };
  if (f & ts.TypeFlags.NumberLiteral) return { t: 'literal', value: (type as ts.NumberLiteralType).value };
  if (f & ts.TypeFlags.StringLiteral) return { t: 'literal', value: (type as ts.StringLiteralType).value };
  if (f & ts.TypeFlags.Number) return { t: 'number' };
  if (f & ts.TypeFlags.String) return { t: 'string' };
  if (f & ts.TypeFlags.Null) return { t: 'literal', value: null };
  if (f & (ts.TypeFlags.Undefined | ts.TypeFlags.Void)) return { t: 'undefined' };
  if (type.isUnion()) return { t: 'union', of: type.types.map((item) => shapeOf(checker, item, at, depth + 1)) };
  if (f & ts.TypeFlags.Object || type.isIntersection()) {
    const name = type.symbol?.name;
    if (name === 'Date') return { t: 'date' };
    if (checker.isTupleType(type)) {
      return { t: 'tuple', of: checker.getTypeArguments(type as ts.TypeReference).map((item) => shapeOf(checker, item, at, depth + 1)) };
    }
    if (checker.isArrayType(type)) {
      return { t: 'array', of: shapeOf(checker, checker.getTypeArguments(type as ts.TypeReference)[0]!, at, depth + 1) };
    }
    if (type.getCallSignatures().length > 0 || type.getConstructSignatures().length > 0) throw new Unsupported('takes a function');
    if (type.isClass() || (type.symbol && type.symbol.flags & ts.SymbolFlags.Class)) throw new Unsupported(`takes an instance of ${name}`);
    if (name && ['Map', 'Set', 'Promise', 'WeakMap', 'RegExp', 'Error', 'ReadonlyMap', 'ReadonlySet'].includes(name)) throw new Unsupported(`takes a ${name}`);
    const props = checker.getPropertiesOfType(type);
    const index = checker.getIndexTypeOfType(type, ts.IndexKind.String);
    if (index && props.length === 0) return { t: 'record', of: shapeOf(checker, index, at, depth + 1) };
    if (props.length === 0) throw new Unsupported('empty or opaque object type');
    return {
      t: 'object',
      props: props.map((prop) => {
        const optional = (prop.flags & ts.SymbolFlags.Optional) !== 0;
        let propType = checker.getTypeOfSymbolAtLocation(prop, at);
        if (optional) propType = checker.getNonNullableType(propType);
        return { name: prop.name, shape: shapeOf(checker, propType, at, depth + 1), optional };
      }),
    };
  }
  throw new Unsupported(`cannot generate ${checker.typeToString(type)}`);
}

/** Says whether a symbol can be called directly with generated inputs, and how. */
export function functionSupport(analysis: Analysis, id: string): Support {
  const unit = analysis.units.get(id);
  if (!unit) return { ok: false, reason: 'not present in this revision' };
  if (unit.kind !== 'function') return { ok: false, reason: `${unit.kind} is not a plain function` };
  if (!unit.exported) return { ok: false, reason: 'not exported' };
  if (unit.file.endsWith('x')) return { ok: false, reason: 'defined in a JSX file' };
  const node = unit.roots[0]!;
  const fn = ts.isVariableDeclaration(node) ? node.initializer : node;
  if (!fn || !(ts.isFunctionDeclaration(fn) || ts.isArrowFunction(fn) || ts.isFunctionExpression(fn))) return { ok: false, reason: 'wrapped function' };
  if (fn.asteriskToken) return { ok: false, reason: 'generator function' };
  if (fn.parameters.length === 0) return { ok: false, reason: 'takes no input' };
  if (isJsxOrHook(unit.name)) return { ok: false, reason: 'React hook' };
  try {
    const params = fn.parameters.map((parameter) => {
      if (parameter.dotDotDotToken) throw new Unsupported('rest parameter');
      const optional = Boolean(parameter.questionToken || parameter.initializer);
      let type = checkerType(analysis, parameter);
      if (optional) type = analysis.checker.getNonNullableType(type);
      return { name: parameter.name.getText(), shape: shapeOf(analysis.checker, type, parameter, 0), optional };
    });
    return { ok: true, target: { id, file: unit.file, exportName: unit.name, params, interesting: [], words: [] } };
  } catch (error) {
    if (error instanceof Unsupported) return { ok: false, reason: error.message };
    throw error;
  }
}

function checkerType(analysis: Analysis, parameter: ts.ParameterDeclaration): ts.Type {
  return analysis.checker.getTypeAtLocation(parameter);
}

function isJsxOrHook(name: string): boolean {
  return /^use[A-Z]/.test(name);
}

/** Numbers written in the given units. Behavior usually changes close to them. */
export function interestingNumbers(analyses: readonly Analysis[], ids: readonly string[]): number[] {
  const out = new Set<number>();
  for (const analysis of analyses) {
    for (const id of ids) {
      const unit = analysis.units.get(id);
      if (unit) for (const value of numericLiterals(unit.roots)) out.add(value);
    }
  }
  return [...out].slice(0, 60);
}
