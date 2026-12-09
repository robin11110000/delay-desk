import { randomUUID } from 'node:crypto';
import { AccountAddress } from '@concordium/web-sdk';
import { config, assetLabel } from '../config.mjs';
import { Store, ConflictError } from '../store.mjs';
import { AuditLog } from '../audit.mjs';
import { hashObject } from '../lib/hash.mjs';
import { signToken, verifyToken } from '../lib/session.mjs';
import { snapshot, liveFlights, sampleForPolicy, resolvePolicy, TAXI_MIN } from '../oracle/oracle.mjs';
import { fetchStates } from '../data/opensky.mjs';
import { quote as priceQuote, THRESHOLDS } from '../underwriter.mjs';
import { paymentRequired, parsePaymentHeader } from '../x402/x402.mjs';
import { accountBalances } from '../chain/payments.mjs';
import { deps } from './deps.mjs';
import { explorerTx, explorerAccount } from '../chain/client.mjs';
import { createRequest, checkPresentation } from '../chain/zkgate.mjs';
import { checkBadge } from '../registry/client.mjs';
import { leaderboard, calibration } from '../forecaster/scoring.mjs';
import { settleIfFinal, retryPending } from './settle-policy.mjs';
import { checkCapacity, solvencyView } from '../risk.mjs';

const ok = (body, status = 200) => ({ status, body });
const err = (status, message, extra = {}) => ({ status, body: { error: message, ...extra } });
const validAccount = (a) => { try { AccountAddress.fromBase58(a); return true; } catch { return false; } };
const RESOLUTION = { taxiAllowanceMin: TAXI_MIN, toleranceMin: 10, minSources: 2, requireFaaCorroboration: true, noDataRefundAfterHours: 24, reviewRefundAfterHours: 6 };

/** Retries a request whose write lost a race (the payment dedupe and settlement claim make replays safe). */
export async function route(req) {
  for (let i = 0; ; i++) {
    try { return await routeOnce(req); } catch (e) { if (!(e instanceof ConflictError) || i >= 3) { if (e instanceof ConflictError) return err(503, 'busy, please retry in a moment'); throw e; } await new Promise((r) => setTimeout(r, 150 * (i + 1) + Math.random() * 200)); }
  }
}

async function routeOnce({ method, path, query = {}, body = {}, headers = {} }) {
  const h = (k) => headers[k] ?? headers[k.toLowerCase()];
  const store = await Store.load();
  const audit = new AuditLog(store);
  const finish = async (res) => { await store.save(); return res; };

  // ---------------------------------------------------------------- read-only
  if (path === '/api/status') return ok(await status(store));
  if (path === '/api/flights') return ok({ flights: await liveFlights(), thresholds: THRESHOLDS, fetchedAt: new Date().toISOString() });
  if (path === '/api/agents') return ok(await agents());
  if (path === '/api/solvency') return ok(solvencyView(store, await deps.balance().catch(() => null)));
  if (path === '/api/check-badge') return query.id ? ok(await checkBadge(query.id, query.network).catch((e) => ({ error: e.message }))) : err(400, 'id required');
  if (path === '/api/ledger') {
    const forecasts = store.data.forecasts;
    return ok({ verify: audit.verify(), entries: store.data.audit.slice(-80).reverse(), anchors: store.data.anchors.slice(-40).reverse(), leaderboard: leaderboard(forecasts), calibration: calibration(forecasts), durable: store.durable });
  }
  if (path === '/api/policies' && method === 'GET') {
    let list = store.data.policies;
    if (query.account) list = list.filter((p) => p.account === query.account);
    return ok({ policies: list.slice(-30).reverse().map(publicPolicy(store)), durable: store.durable });
  }

  // ---------------------------------------------------------------- ZK gate (Verify and Access)
  if (path === '/api/verify/request' && method === 'POST') {
    if (!validAccount(body.account)) return err(400, 'valid Concordium account required');
    if (!deps.desk()) return err(503, 'desk wallet is not configured');
    try { const r = await createRequest({ account: body.account, store }); return finish(ok(r)); } catch (e) { return err(502, `could not anchor verification request: ${e.message}`); }
  }
  if (path === '/api/verify/presentation' && method === 'POST') {
    if (!validAccount(body.account)) return err(400, 'valid Concordium account required');
    try {
      const r = await checkPresentation({ request: body.request, presentation: body.presentation, account: body.account, store });
      if (!r.ok) return finish(err(403, r.reason));
      store.data.anchors.push({ kind: 'zk-verification', ref: body.account, hash: null, txHash: r.auditAnchorTx, explorerUrl: r.explorerUrl, ts: new Date().toISOString() });
      audit.append({ actor: 'verifier', action: 'zk_gate_passed', ref: body.account, detail: { auditAnchorTx: r.auditAnchorTx, requestAnchorTx: r.requestAnchorTx, claim: `age>=${config.minAge}${config.requireEU ? ' & EU residency' : ''}` } });
      return finish(ok({ gateToken: signToken({ kind: 'gate', account: body.account }, 3600), ...r }));
    } catch (e) { return err(502, `verification failed: ${e.message}`); }
  }

  // ---------------------------------------------------------------- quote -> sponsor -> pay -> policy
  if (path === '/api/quote' && method === 'POST') {
    if (!validAccount(body.account)) return err(400, 'connect a wallet first (valid Concordium account required)');
    if (!deps.desk()) return err(503, 'desk wallet is not configured on this deployment');
    if (config.requireGate) {
      const g = verifyToken(body.gateToken);
      if (!g.ok || g.value.kind !== 'gate' || g.value.account !== body.account) return err(403, 'prove your identity first (zero-knowledge age check)', { code: 'zk_gate_required' });
    }
    const thresholdMin = Number(body.thresholdMin);
    if (!THRESHOLDS.includes(thresholdMin)) return err(400, `thresholdMin must be one of ${THRESHOLDS.join(', ')}`);
    const snap = await snapshot(body.flight);
    if (snap.error) return err(400, snap.error);
    if (!snap.airborne || !snap.etaMinutes || snap.etaMinutes < 1 || !snap.route?.destination) return err(409, 'that flight is not airborne with a known route; pick one from the live list');
    if (snap.etaMinutes > 240) return err(409, 'flight lands in more than 4 hours; pick one landing sooner');
    const cap = checkCapacity({ store, balanceCcd: await deps.balance().catch(() => null), destination: snap.route.destination.iata, account: body.account, payout: config.payout, etaMinutes: snap.etaMinutes });
    if (!cap.ok) return err(409, cap.reason, { code: cap.code });
    const nowMs = Date.now();
    const terms = { flight: snap.flight.flight, baselineKind: 'eta-at-purchase', baselineArrivalMs: nowMs + (snap.etaMinutes + TAXI_MIN) * 60_000, thresholdMin, payout: config.payout, asset: assetLabel(), resolution: RESOLUTION };
    const p = priceQuote({ thresholdMin, snap });
    const intentHash = hashObject({ terms, account: body.account, premium: p.premium });
    const q = { terms, termsHash: hashObject(terms), intentHash, account: body.account, premium: p.premium, payout: p.payout, loading: p.loading, forecast: p.forecast, comparison: p.comparison, route: snap.route, flight: snap.flight, snapshot: { etaMinutes: snap.etaMinutes, distanceToDestKm: snap.distanceToDestKm, faa: snap.faa, source: snap.source, fetchedAt: snap.fetchedAt }, asset: assetLabel(), payTo: deps.deskAddress() };
    return ok({ quote: q, token: signToken({ kind: 'quote', q }, 300) });
  }
  if (path === '/api/sponsor' && method === 'POST') {
    const t = verifyToken(body.token);
    if (!t.ok || t.value.kind !== 'quote') return err(400, `quote ${t.reason || 'invalid'}: request a new one`);
    const q = t.value.q;
    try { return ok({ sponsoredTransaction: await deps.sponsoredPremium({ sender: q.account, amount: q.premium, intentHashHex: q.intentHash }), premium: q.premium, asset: q.asset, memoHex: q.intentHash }); }
    catch (e) { return err(502, `could not build sponsored transaction: ${e.message}`); }
  }
  if (path === '/api/policy' && method === 'POST') {
    const t = verifyToken(body.token);
    if (!t.ok || t.value.kind !== 'quote') return err(400, `quote ${t.reason || 'invalid'}: request a new one`);
    const q = t.value.q;
    const hdr = h('x-payment');
    if (!hdr) return { status: 402, body: paymentRequired({ amount: q.premium, payTo: q.payTo, resource: '/api/policy', description: `Delay cover ${q.flight.flight}: pays ${q.payout} ${q.asset} if it lands ${q.terms.thresholdMin}+ min after the predicted time`, memoHex: q.intentHash }) };
    const pay = parsePaymentHeader(hdr);
    if (!pay.ok) return err(402, pay.reason);
    if (store.data.policies.some((p) => p.payment.txHash === pay.txHash)) return err(409, 'this payment already bought a policy');
    const v = await deps.verifyPaymentOnChain(pay.txHash, { from: q.account, to: q.payTo, minAmount: q.premium, intentHashHex: q.intentHash });
    if (!v.ok) return { status: v.pending ? 202 : 402, body: { error: v.reason, pending: !!v.pending, ...paymentRequired({ amount: q.premium, payTo: q.payTo, resource: '/api/policy', memoHex: q.intentHash }) } };
    const policy = { id: randomUUID(), flight: q.flight, route: q.route, account: q.account, terms: q.terms, termsHash: q.termsHash, intentHash: q.intentHash, premium: q.premium, payout: q.payout, asset: q.asset, forecast: q.forecast, comparison: q.comparison,
      payment: { txHash: pay.txHash, explorerUrl: explorerTx(pay.txHash), finalized: !!v.finalized, paid: v.paid }, status: 'ACTIVE', createdAt: new Date().toISOString() };
    store.data.policies.push(policy);
    for (const f of [q.forecast, q.comparison]) store.data.forecasts.push({ policyId: policy.id, forecasterId: f.forecasterId, ownerRef: deps.deskAddress(), probability: f.probability, outcome: null });
    audit.append({ actor: 'underwriter', action: 'policy_issued', ref: policy.id, detail: { termsHash: policy.termsHash, premium: policy.premium, paymentTx: pay.txHash, forecast: q.forecast.probability } });
    try { const a = await deps.anchorHash(policy.termsHash); policy.termsAnchor = { txHash: a.txHash, explorerUrl: a.explorerUrl }; store.data.anchors.push({ kind: 'terms', ref: policy.id, hash: policy.termsHash, ...a, ts: new Date().toISOString() }); } catch (e) { policy.termsAnchorError = e.message; }
    await sampleForPolicy(store, policy).catch(() => 0);
    return finish(ok(publicPolicy(store)(policy), 201));
  }

  // ---------------------------------------------------------------- settlement
  const m = path.match(/^\/api\/policies\/([\w-]+)\/check$/);
  if (m && method === 'POST') {
    const policy = store.data.policies.find((p) => p.id === m[1]);
    if (!policy) return err(404, 'unknown policy');
    if (policy.status === 'ACTIVE') {
      await sampleForPolicy(store, policy, await fetchStates().then((a) => a.states).catch(() => null)).catch(() => 0);
      const r = await resolvePolicy(store, policy);
      policy.lastCheck = { at: new Date().toISOString(), state: r.verdict.state, reason: r.verdict.reason };
      await settleIfFinal(store, policy, r);
    }
    return finish(ok(publicPolicy(store)(policy)));
  }
  if (path === '/api/cron/run' && (method === 'POST' || method === 'GET')) {
    if (!config.cronSecret || (h('x-cron-secret') !== config.cronSecret && query.secret !== config.cronSecret)) return err(401, 'bad cron secret');
    const os = await fetchStates().then((a) => a.states).catch(() => null);
    const out = { active: 0, sampled: 0, settled: 0, openskyOk: !!os };
    for (const policy of store.data.policies.filter((p) => p.status === 'ACTIVE')) {
      out.active++;
      out.sampled += await sampleForPolicy(store, policy, os).catch(() => 0);
      const r = await resolvePolicy(store, policy);
      policy.lastCheck = { at: new Date().toISOString(), state: r.verdict.state, reason: r.verdict.reason };
      try { if ((await settleIfFinal(store, policy, r)).settled) out.settled++; } catch (e) { if (e instanceof ConflictError) { out.conflict = true; break; } throw e; }
    }
    out.retried = await retryPending(store).catch(() => 0);
    store.data.lastCron = { at: new Date().toISOString(), ...out };
    return finish(ok(out));
  }
  return err(404, 'not found');
}

const publicPolicy = (store) => (p) => ({ ...p, samples: Object.fromEntries(Object.entries(store.data.tracks[p.id] || {}).map(([k, v]) => [k, v.length])) });

async function agents() {
  const d = deps.deskAddress();
  const out = { desk: d, deskExplorer: d ? explorerAccount(d) : null, registry: config.registryUrl, owned: null, byRole: {} };
  if (d) out.owned = await checkBadge(d, config.network).catch((e) => ({ error: e.message }));
  for (const [role, badge] of Object.entries(config.badges)) if (badge) out.byRole[role] = await checkBadge(badge, config.network).catch((e) => ({ error: e.message }));
  return out;
}

async function status(store) {
  const d = deps.deskAddress();
  let balance = null;
  if (d) balance = await accountBalances(d).catch((e) => ({ error: e.message }));
  const checks = [];
  const add = (id, label, okk, detail) => checks.push({ id, label, ok: !!okk, detail });
  add('desk', 'Desk wallet loaded', d, d ? d : 'set DESK_WALLET_JSON');
  add('funds', 'Desk wallet funded', balance && balance.ccd > 50, balance?.error ?? (balance ? `${balance.ccd.toFixed(2)} CCD` : 'unknown'));
  add('session', 'SESSION_SECRET set', config.sessionSecret, config.sessionSecret ? 'ok' : 'required to sign quotes');
  add('store', 'Durable storage', store.durable, store.durable ? store.mode : 'in-memory only: policies vanish between requests');
  add('cron', 'Cron secret set', config.cronSecret, config.cronSecret ? (store.data.lastCron ? `last run ${store.data.lastCron.at}` : 'never run yet') : 'required for automatic settlement');
  add('gate', 'ZK identity gate', config.requireGate, config.requireGate ? `age >= ${config.minAge}${config.requireEU ? ' + EU residency' : ''}` : 'disabled');
  return {
    app: 'delay-desk', version: '0.2.0', network: config.network, genesisHash: config.genesisHash, explorer: config.explorer,
    asset: assetLabel(), assetKind: config.asset.kind, payout: config.payout, thresholds: THRESHOLDS,
    desk: d, deskExplorer: d ? explorerAccount(d) : null, gateRequired: config.requireGate, minAge: config.minAge, requireEU: config.requireEU,
    ready: checks.filter((c) => ['desk', 'funds', 'session', 'store'].includes(c.id)).every((c) => c.ok), checks,
    counts: { policies: store.data.policies.length, anchors: store.data.anchors.length, audit: store.data.audit.length },
  };
}
