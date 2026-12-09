import { hashObject } from './lib/hash.mjs';

/**
 * Append-only, hash-chained audit log. Each entry commits to the previous entry's hash, so any edit
 * or deletion breaks the chain. The head hash is what gets anchored on Concordium (register_data),
 * which gives a timestamped, tamper-evident record of every automated decision that moved money.
 * This is the building block for EU AI Act Article 12 style record keeping.
 */
export class AuditLog {
  constructor(store) { this.store = store; }
  get entries() { return this.store.data.audit; }
  head() { return this.entries.at(-1)?.hash ?? null; }

  append({ actor, action, ref = null, detail = {} }) {
    const body = { seq: this.entries.length + 1, ts: new Date().toISOString(), actor, action, ref, detail, prev: this.head() };
    const entry = { ...body, hash: hashObject(body) };
    this.entries.push(entry);
    this.store.save();
    return entry;
  }

  /** Re-derives every hash. Returns { ok, brokenAt }. */
  verify() {
    let prev = null;
    for (const e of this.entries) {
      const { hash, ...body } = e;
      if (body.prev !== prev || hashObject(body) !== hash) return { ok: false, brokenAt: e.seq };
      prev = hash;
    }
    return { ok: true, brokenAt: null, length: this.entries.length, head: prev };
  }
}
