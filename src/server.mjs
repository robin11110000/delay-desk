// Local dev server: serves the built frontend (dist/) and the same API router the Vercel function uses.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { config } from './config.mjs';
import { route } from './api/router.mjs';

const DIST = join(process.cwd(), 'dist');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.wasm': 'application/wasm' };
const json = (res, code, body) => { res.writeHead(code, { 'content-type': 'application/json', 'access-control-allow-origin': '*' }); res.end(JSON.stringify(body, (_, v) => (v === Infinity ? 'closed' : typeof v === 'bigint' ? v.toString() : v))); };
const readBody = (req) => new Promise((ok) => { let d = ''; req.on('data', (c) => (d += c)); req.on('end', () => { try { ok(d ? JSON.parse(d) : {}); } catch { ok(null); } }); });

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (url.pathname.startsWith('/api/')) {
      const body = req.method === 'POST' ? await readBody(req) : {};
      if (body === null) return json(res, 400, { error: 'invalid JSON body' });
      const r = await route({ method: req.method, path: url.pathname, query: Object.fromEntries(url.searchParams), body, headers: req.headers });
      return json(res, r.status, r.body);
    }
    let rel = url.pathname === '/' ? '/index.html' : url.pathname;
    let file = normalize(join(DIST, rel));
    if (!file.startsWith(DIST)) return json(res, 403, { error: 'forbidden' });
    const buf = await readFile(file).catch(() => readFile(join(DIST, 'index.html')));
    res.writeHead(200, { 'content-type': MIME[extname(file)] || 'text/html' });
    res.end(buf);
  } catch (e) { json(res, 500, { error: e.message }); }
}).listen(config.port, () => console.log(`Delay Desk on http://localhost:${config.port}  (network=${config.network})`));
