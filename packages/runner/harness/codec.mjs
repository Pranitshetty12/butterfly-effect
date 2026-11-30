// Turns any JavaScript value into plain JSON and back. Shared by the host and the sandbox.

const MAX_DEPTH = 24;

export function encode(value, seen = [], depth = 0) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number') {
    if (Number.isNaN(value)) return { $: 'NaN' };
    if (value === Infinity) return { $: 'Infinity' };
    if (value === -Infinity) return { $: '-Infinity' };
    if (Object.is(value, -0)) return { $: '-0' };
    return value;
  }
  if (value === undefined) return { $: 'undefined' };
  if (typeof value === 'bigint') return { $: 'bigint', v: String(value) };
  if (typeof value === 'function') return { $: 'function', v: value.name };
  if (typeof value === 'symbol') return { $: 'symbol', v: String(value) };
  if (seen.includes(value)) return { $: 'cycle' };
  if (depth > MAX_DEPTH) return { $: 'too-deep' };
  const next = [...seen, value];
  const inner = (item) => encode(item, next, depth + 1);
  try {
    if (value instanceof Date) return { $: 'date', v: Number.isNaN(value.getTime()) ? null : value.toISOString() };
    if (value instanceof RegExp) return { $: 'regexp', v: String(value) };
    if (value instanceof Error) return { $: 'error', name: value.name, message: String(value.message), v: inner({ ...value }) };
    if (value instanceof Map) return { $: 'map', v: [...value].map(([k, v]) => [inner(k), inner(v)]) };
    if (value instanceof Set) return { $: 'set', v: [...value].map(inner) };
    if (ArrayBuffer.isView(value)) return { $: 'bytes', v: Buffer.from(value.buffer, value.byteOffset, value.byteLength).toString('hex') };
    if (Array.isArray(value)) return Array.from(value, inner);
    const out = Object.create(null);
    for (const key of Object.keys(value).sort()) out[key] = inner(value[key]);
    const proto = Object.getPrototypeOf(value);
    const name = proto && proto !== Object.prototype ? (proto.constructor?.name ?? '') : '';
    if (name) return { $: 'instance', name, v: { ...out } };
    if ('$' in out || '__proto__' in out) return { $: 'object', v: Object.entries(out) };
    return { ...out };
  } catch (error) {
    return { $: 'unreadable', v: String(error?.message ?? error) };
  }
}

export function decode(value) {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(decode);
  switch (value.$) {
    case undefined:
      return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, decode(item)]));
    case 'undefined':
      return undefined;
    case 'NaN':
      return NaN;
    case 'Infinity':
      return Infinity;
    case '-Infinity':
      return -Infinity;
    case '-0':
      return -0;
    case 'bigint':
      return BigInt(value.v);
    case 'date':
      return new Date(value.v ?? NaN);
    case 'map':
      return new Map(value.v.map(([k, v]) => [decode(k), decode(v)]));
    case 'set':
      return new Set(value.v.map(decode));
    case 'object':
      return Object.fromEntries(value.v.map(([key, item]) => [key, decode(item)]));
    case 'instance':
      return decode(value.v);
    default:
      throw new TypeError(`cannot decode ${value.$}`);
  }
}

const NAME = /^[A-Za-z_$][\w$]*$/;

/** JavaScript source that builds the encoded value. */
export function toSource(value, indent = '') {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  const pad = `${indent}  `;
  const list = (items, open, close) => {
    if (items.length === 0) return open + close;
    const flat = `${open === '{' ? '{ ' : open}${items.join(', ')}${close === '}' ? ' }' : close}`;
    return flat.length <= 80 && !flat.includes('\n') ? flat : `${open}\n${items.map((item) => pad + item).join(',\n')},\n${indent}${close}`;
  };
  if (Array.isArray(value)) return list(value.map((item) => toSource(item, pad)), '[', ']');
  const object = (entries) => list(entries.map(([key, item]) => `${NAME.test(key) ? key : JSON.stringify(key)}: ${toSource(item, pad)}`), '{', '}');
  switch (value.$) {
    case undefined:
      return object(Object.entries(value));
    case 'object':
      return object(value.v);
    case 'instance':
      return object(Object.entries(value.v));
    case 'undefined':
    case 'NaN':
    case 'Infinity':
    case '-Infinity':
    case '-0':
      return value.$;
    case 'bigint':
      return `${value.v}n`;
    case 'date':
      return value.v === null ? 'new Date(NaN)' : `new Date(${JSON.stringify(value.v)})`;
    case 'map':
      return `new Map(${toSource(value.v, indent)})`;
    case 'set':
      return `new Set(${toSource(value.v, indent)})`;
    default:
      return `/* ${value.$} */ undefined`;
  }
}

/** True when two encoded values are the same. */
export function same(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}
