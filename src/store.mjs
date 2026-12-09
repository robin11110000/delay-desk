import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { dirname } from 'node:path';
import { config } from './config.mjs';

const EMPTY = () => ({ policies: [], forecasts: [], settlements: [], audit: [], tracks: {}, anchors: [], gates: [], faucet: {} });
const KEY = 'delaydesk:state:v1', VKEY = 'delaydesk:state:v1:ver';
const CAS = "if (tonumber(redis.call('GET', KEYS[2]) or '0') ~= tonumber(ARGV[1])) then return 0 end redis.call('SET', KEYS[1], ARGV[2]) redis.call('INCR', KEYS[2]) return 1";

export class ConflictError extends Error { constructor() { super('state was changed by another request'); this.name = 'ConflictError'; } }
const redisCmd = async (cmd) => {
  const r = await fetch(config.redis.url, { method: 'POST', headers: { authorization: `Bearer ${config.redis.token}` }, body: JSON.stringify(cmd) });
  if (!r.ok) throw new Error(`redis ${cmd[0]} failed: HTTP ${r.status}`);
  return (await r.json()).result;
};
let testMemory = null; // DELAYDESK_STORE=memory: one shared in-memory document (used by tests; never touches disk)

/**
 * Persistence for a serverless world: the whole state is one JSON document.
 *  - Upstash/Vercel KV Redis (REST) when UPSTASH_REDIS_REST_URL / KV_REST_API_URL are set (production),
 *  - a JSON file locally,
 *  - memory only otherwise (tests; `durable` is false so the UI can warn).
 * Load at the start of a request, `await save()` at the end. Redis writes are compare-and-set on a version counter:
 * a writer holding a stale copy gets a ConflictError instead of silently overwriting someone else's change (a lost
 * policy record after a paid premium). The router retries conflicting requests; settlement claims a policy first.
 */
export class Store {
  constructor(data = EMPTY(), mode = 'memory', file = null, version = 0) { this.data = { ...EMPTY(), ...data }; this.mode = mode; this.file = file; this.version = version; }
  get durable() { return !['memory', 'test-memory'].includes(this.mode); }

  static resetMemory() { testMemory = null; }

  static async load({ file = 'data/store.json' } = {}) {
    if (process.env.DELAYDESK_STORE === 'memory') return new Store((testMemory ||= EMPTY()), 'test-memory');
    if (config.redis.url) {
      const version = Number((await redisCmd(['GET', VKEY])) ?? 0); // version first: a racing write makes our save fail, never corrupt
      const raw = await redisCmd(['GET', KEY]);
      return new Store(raw ? JSON.parse(raw) : EMPTY(), 'redis', null, version);
    }
    if (process.env.VERCEL) return new Store(EMPTY(), 'memory');
    let data = EMPTY();
    if (file && existsSync(file)) { try { data = JSON.parse(readFileSync(file, 'utf8')); } catch { /* corrupt file: start fresh */ } }
    return new Store(data, file ? 'file' : 'memory', file);
  }

  async save() {
    if (this.mode === 'redis') {
      const won = await redisCmd(['EVAL', CAS, 2, KEY, VKEY, String(this.version), JSON.stringify(this.data)]);
      if (Number(won) !== 1) throw new ConflictError();
      this.version++;
    } else if (this.mode === 'file' && this.file) {
      mkdirSync(dirname(this.file), { recursive: true });
      writeFileSync(this.file + '.tmp', JSON.stringify(this.data, null, 2));
      renameSync(this.file + '.tmp', this.file);
    }
  }
}
