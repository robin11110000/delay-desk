import { createHmac, timingSafeEqual } from 'node:crypto';
import { config } from '../config.mjs';

const b64 = (b) => Buffer.from(b).toString('base64url');
const sig = (payload) => createHmac('sha256', config.sessionSecret).update(payload).digest('base64url');

/** Compact signed token: base64url(JSON).hmac. Used for price quotes and the ZK-gate pass. */
export function signToken(obj, ttlSec) {
  if (!config.sessionSecret) throw new Error('SESSION_SECRET is not configured');
  const body = b64(JSON.stringify({ ...obj, exp: Date.now() + ttlSec * 1000 }));
  return `${body}.${sig(body)}`;
}

export function verifyToken(token) {
  if (!config.sessionSecret) return { ok: false, reason: 'SESSION_SECRET is not configured' };
  const [body, mac] = String(token || '').split('.');
  if (!body || !mac) return { ok: false, reason: 'malformed token' };
  const want = Buffer.from(sig(body)), got = Buffer.from(mac);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return { ok: false, reason: 'bad signature' };
  const obj = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  if (Date.now() > obj.exp) return { ok: false, reason: 'expired' };
  return { ok: true, value: obj };
}
