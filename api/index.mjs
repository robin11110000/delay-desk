// Vercel serverless entry: every /api/* request is rewritten here (see vercel.json) and handled by the shared router.
import { route } from '../src/api/router.mjs';

export default async function handler(req, res) {
  try {
    const url = new URL(req.url, 'http://x');
    const path = '/api/' + String(req.query?.path ?? url.pathname.replace(/^\/api\/?/, '')).replace(/^\/+/, '');
    const query = { ...req.query }; delete query.path;
    const r = await route({ method: req.method, path: path.replace(/\/+$/, ''), query, body: req.body || {}, headers: req.headers });
    res.setHeader('cache-control', 'no-store');
    res.setHeader('content-type', 'application/json'); res.status(r.status).send(JSON.stringify(r.body, (_, v) => (v === Infinity ? 'closed' : typeof v === 'bigint' ? v.toString() : v)));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
}
