import { createHash } from 'node:crypto';

/** Deterministic JSON: object keys sorted recursively, no whitespace. */
export function canonicalize(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonicalize).join(',') + ']';
  const keys = Object.keys(value).filter((k) => value[k] !== undefined).sort();
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + canonicalize(value[k])).join(',') + '}';
}

export function sha256Hex(input) {
  return createHash('sha256').update(input).digest('hex');
}

/** Hash of the canonical form of an object. This is what gets anchored on chain. */
export function hashObject(obj) {
  return sha256Hex(canonicalize(obj));
}
