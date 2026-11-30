// Loaded before any project code. Makes time, randomness and generated ids repeatable.
import crypto from 'node:crypto';
import { syncBuiltinESMExports } from 'node:module';

const RealDate = Date;
let clock = RealDate.parse('2026-03-05T14:30:00.000Z');
let state = 1;

function next() {
  state = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return (t ^ (t >>> 14)) >>> 0;
}

globalThis.Date = new Proxy(RealDate, {
  construct: (target, args, newTarget) => Reflect.construct(target, args.length === 0 ? [clock] : args, newTarget),
  apply: () => new RealDate(clock).toString(),
  get: (target, key, receiver) => (key === 'now' ? () => clock : Reflect.get(target, key, receiver)),
});

Math.random = () => next() / 4294967296;

function fill(view) {
  const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  for (let i = 0; i < bytes.length; i++) bytes[i] = next() & 255;
  return view;
}
function uuid() {
  const hex = Buffer.from(fill(new Uint8Array(16))).toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20)}`;
}
crypto.randomBytes = (size, callback) => {
  const bytes = fill(Buffer.alloc(size));
  if (!callback) return bytes;
  queueMicrotask(() => callback(null, bytes));
  return undefined;
};
crypto.randomUUID = uuid;
crypto.randomInt = (min, max, callback) => {
  if (max === undefined || typeof max === 'function') [min, max, callback] = [0, min, max];
  const value = min + (next() % (max - min));
  if (!callback) return value;
  queueMicrotask(() => callback(null, value));
  return undefined;
};
crypto.randomFillSync = fill;
Object.defineProperty(crypto, 'getRandomValues', { value: fill, configurable: true, enumerable: true });
syncBuiltinESMExports();
Object.defineProperty(globalThis.crypto, 'randomUUID', { value: uuid, configurable: true });
Object.defineProperty(globalThis.crypto, 'getRandomValues', { value: fill, configurable: true });

export function setClock(iso) {
  clock = RealDate.parse(iso);
}
export function reseed(seed = 1) {
  state = seed | 0;
}
