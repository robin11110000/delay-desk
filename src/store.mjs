import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { dirname } from 'node:path';

/** Tiny JSON-file store. Fine for a demo; swap for Postgres in production. */
export class Store {
  constructor(file = 'data/store.json') {
    this.file = file;
    this.data = { policies: [], forecasts: [], settlements: [], audit: [], tracks: {}, agents: [] };
    if (existsSync(file)) {
      try { Object.assign(this.data, JSON.parse(readFileSync(file, 'utf8'))); } catch { /* start fresh on corrupt file */ }
    }
  }
  save() {
    if (!this.file) return;
    mkdirSync(dirname(this.file), { recursive: true });
    const tmp = this.file + '.tmp';
    writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    renameSync(tmp, this.file);
  }
}
