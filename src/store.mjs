import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { dirname } from 'node:path';
import { config } from './config.mjs';

const EMPTY = () => ({ policies: [], forecasts: [], settlements: [], audit: [], tracks: {}, anchors: [], gates: [], faucet: {} });
const KEY = 'delaydesk:state:v1';
let testMemory = null; // DELAYDESK_STORE=memory: one shared in-memory document (used by tests; never touches disk)

/**
 * Persistence for a serverless world: the whole state is one JSON document.
 *  - Upstash/Vercel KV Redis (REST) when UPSTASH_REDIS_REST_URL / KV_REST_API_URL are set (production),
 *  - a JSON file locally,
 *  - memory only otherwise (tests; `durable` is false so the UI can warn).
 * Load at the start of a request, `await save()` at the end. Concurrent writers can overwrite each other;
 * acceptable for a demo-scale desk, and the cron job is the only periodic writer.
 */
export class Store {
  constructor(data = EMPTY(), mode = 'memory', file = null) { this.data = { ...EMPTY(), ...data }; this.mode = mode; this.file = file; }
  get durable() { return !['memory', 'test-memory'].includes(this.mode); }

  static resetMemory() { testMemory = null; }

  static async load({ file = 'data/store.json' } = {}) {
    if (process.env.DELAYDESK_STORE === 'memory') return new Store((testMemory ||= EMPTY()), 'test-memory');
    if (config.redis.url) {
      const r = await fetch(`${config.redis.url}/get/${KEY}`, { headers: { authorization: `Bearer ${config.redis.token}` } });
      if (!r.ok) throw new Error(`redis get failed: HTTP ${r.status}`);
      const { result } = await r.json();
      return new Store(result ? JSON.parse(result) : EMPTY(), 'redis');
    }
    if (process.env.VERCEL) return new Store(EMPTY(), 'memory');
    let data = EMPTY();
    if (file && existsSync(file)) { try { data = JSON.parse(readFileSync(file, 'utf8')); } catch { /* corrupt file: start fresh */ } }
    return new Store(data, file ? 'file' : 'memory', file);
  }

  async save() {
    if (this.mode === 'redis') {
      const r = await fetch(`${config.redis.url}/set/${KEY}`, { method: 'POST', headers: { authorization: `Bearer ${config.redis.token}` }, body: JSON.stringify(this.data) });
      if (!r.ok) throw new Error(`redis set failed: HTTP ${r.status}`);
    } else if (this.mode === 'file' && this.file) {
      mkdirSync(dirname(this.file), { recursive: true });
      writeFileSync(this.file + '.tmp', JSON.stringify(this.data, null, 2));
      renameSync(this.file + '.tmp', this.file);
    }
  }
}
