import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { extname, join, normalize } from 'node:path';
import { config } from './config.mjs';
import { Store } from './store.mjs';
import { AuditLog } from './audit.mjs';
import { snapshot, resolvePolicy } from './oracle/oracle.mjs';
import { quote, PAYOUT } from './underwriter.mjs';
import { hashObject } from './lib/hash.mjs';
import { parseFlight } from './lib/airlines.mjs';
import { paymentRequired, checkPayment } from './x402/x402.mjs';
import { requireVerifiedAgent, checkBadge } from './registry/client.mjs';
import { leaderboard, calibration } from './forecaster/scoring.mjs';
import { sampleTracks, touchdownFor } from './oracle/tracker.mjs';

const store = new Store();
const audit = new AuditLog(store);
const PUBLIC = join(process.cwd(), 'public');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };

const send = (res, code, body, headers = {}) => {
  res.writeHead(code, { 'content-type': 'application/json', 'access-control-allow-origin': '*', ...headers });
  res.end(typeof body === 'string' ? body : JSON.stringify(body, (_, v) => (v === Infinity ? 'closed' : v)));
};
const readBody = (req) => new Promise((ok) => { let d = ''; req.on('data', (c) => (d += c)); req.on('end', () => { try { ok(d ? JSON.parse(d) : {}); } catch { ok(null); } }); });

async function route(req, res, url) {
  const p = url.pathname;
  if (p === '/api/health') return send(res, 200, { ok: true, network: config.network, simulatePayments: config.simulatePayments });

  if (p.startsWith('/api/snapshot/')) {
    const s = await snapshot(decodeURIComponent(p.split('/').pop()));
    return send(res, s.error ? 400 : 200, s);
  }

  if (p === '/api/quote') {
    const flight = url.searchParams.get('flight'); const thresholdMin = Number(url.searchParams.get('thresholdMin') || 60);
    const snap = await snapshot(flight);
    if (snap.error) return send(res, 400, snap);
    return send(res, 200, { snapshot: snap, ...quote({ thresholdMin, snap }) });
  }

  if (p === '/api/policy' && req.method === 'POST') {
    const body = await readBody(req);
    if (!body?.flight || !body.scheduledArrival || !body.travellerAccount) return send(res, 400, { error: 'flight, scheduledArrival (ISO) and travellerAccount are required' });
    const f = parseFlight(body.flight);
    const scheduledArrivalMs = Date.parse(body.scheduledArrival);
    if (!f || !Number.isFinite(scheduledArrivalMs)) return send(res, 400, { error: 'invalid flight or scheduledArrival' });
    const thresholdMin = Number(body.thresholdMin || 60);
    const snap = await snapshot(body.flight);
    const q = quote({ thresholdMin, snap });
    const payTo = config.accounts.underwriter;
    if (!payTo) return send(res, 503, { error: 'UNDERWRITER_ACCOUNT is not configured (see .env.example)' });
    const hdr = req.headers['x-payment'];
    if (!hdr) return send(res, 402, paymentRequired({ amount: q.premium, payTo, resource: '/api/policy', description: `Delay cover ${f.flight} >= ${thresholdMin} min, payout ${PAYOUT} ${config.plt.tokenId}` }));
    const paid = await checkPayment(hdr, { amount: q.premium, payTo });
    if (!paid.ok) return send(res, 402, { ...paymentRequired({ amount: q.premium, payTo, resource: '/api/policy' }), error: paid.reason });
    if (store.data.policies.some((x) => x.payment?.txHash === paid.txHash)) return send(res, 409, { error: 'this payment already bought a policy' });
    const terms = { flight: f.flight, scheduledArrivalMs, thresholdMin, payout: PAYOUT, token: config.plt.tokenId, resolution: { taxiAllowanceMin: 8, toleranceMin: 10, minSources: 2, requireFaaCorroboration: true, noDataRefundAfterHours: 24 } };
    const policy = { id: randomUUID(), flight: f, route: snap.route, travellerAccount: body.travellerAccount, terms, termsHash: hashObject(terms), premium: q.premium, forecast: q.forecast, payment: { txHash: paid.txHash, simulated: !!paid.simulated, paid: paid.paid }, createdAt: new Date().toISOString(), status: 'ACTIVE' };
    store.data.policies.push(policy);
    store.data.forecasts.push({ policyId: policy.id, forecasterId: q.forecast.forecasterId, ownerRef: config.badges.forecaster || 'unregistered-demo-owner', probability: q.forecast.probability, outcome: null, demo: !config.badges.forecaster });
    audit.append({ actor: 'underwriter', action: 'policy_issued', ref: policy.id, detail: { termsHash: policy.termsHash, premium: policy.premium, simulatedPayment: policy.payment.simulated } });
    return send(res, 201, policy);
  }

  const m = p.match(/^\/api\/policy\/([\w-]+)\/resolve$/);
  if (m && req.method === 'POST') {
    const policy = store.data.policies.find((x) => x.id === m[1]);
    if (!policy) return send(res, 404, { error: 'unknown policy' });
    const { bundle, evidenceHash, verdict } = await resolvePolicy(policy, { touchdown: touchdownFor(store, policy) });
    audit.append({ actor: 'oracle', action: 'verdict', ref: policy.id, detail: { state: verdict.state, delayMinutes: verdict.delayMinutes, evidenceHash } });
    if (['DELAYED', 'ON_TIME', 'CANCELLED', 'NO_DATA'].includes(verdict.state) && policy.status === 'ACTIVE') {
      policy.status = verdict.state;
      const fc = store.data.forecasts.find((x) => x.policyId === policy.id);
      if (fc && (verdict.state === 'DELAYED' || verdict.state === 'ON_TIME')) fc.outcome = verdict.state === 'DELAYED';
      store.data.settlements.push({ policyId: policy.id, state: verdict.state, evidenceHash, payout: verdict.state === 'DELAYED' ? policy.terms.payout : 0, refund: verdict.state === 'NO_DATA' || verdict.state === 'CANCELLED' ? policy.premium : 0, executed: false, note: 'settlement transfer must be signed by the underwriter account (see scripts/)' });
      audit.append({ actor: 'underwriter', action: 'settlement_decided', ref: policy.id, detail: { state: verdict.state } });
    }
    store.save();
    return send(res, 200, { bundle, evidenceHash, verdict });
  }

  if (p === '/api/policies') return send(res, 200, store.data.policies);
  if (p === '/api/settlements') return send(res, 200, store.data.settlements);
  if (p === '/api/leaderboard') return send(res, 200, { leaderboard: leaderboard(store.data.forecasts), calibration: calibration(store.data.forecasts) });
  if (p === '/api/audit') return send(res, 200, { verify: audit.verify(), head: audit.head(), entries: store.data.audit });

  if (p === '/api/agents') {
    const out = {};
    for (const [role, badge] of Object.entries(config.badges)) out[role] = badge ? await requireVerifiedAgent(badge) : { ok: false, reasons: ['not registered yet: set BADGE_' + role.toUpperCase()] };
    return send(res, 200, out);
  }
  if (p.startsWith('/api/check-badge/')) return send(res, 200, await checkBadge(p.split('/').pop(), url.searchParams.get('network') || config.network).catch((e) => ({ error: e.message })));

  return false;
}

setInterval(() => sampleTracks(store).catch((e) => console.error('track sampling:', e.message)), 60_000).unref();

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (req.method === 'OPTIONS') return send(res, 204, '', { 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' });
    if (url.pathname.startsWith('/api/')) { if ((await route(req, res, url)) === false) send(res, 404, { error: 'not found' }); return; }
    let rel = url.pathname === '/' ? '/index.html' : url.pathname;
    if (rel.startsWith('/agents/')) rel = '/..' + rel; // serve agent cards from ./agents
    const file = normalize(join(PUBLIC, rel));
    if (!file.startsWith(process.cwd())) return send(res, 403, { error: 'forbidden' });
    const buf = await readFile(file);
    res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream' });
    res.end(buf);
  } catch (e) {
    if (e.code === 'ENOENT') return send(res, 404, { error: 'not found' });
    send(res, 500, { error: e.message });
  }
}).listen(config.port, () => console.log(`Delay Desk on http://localhost:${config.port}  (network=${config.network}, simulatePayments=${config.simulatePayments})`));
