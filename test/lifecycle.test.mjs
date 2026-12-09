import { test } from 'node:test';
import assert from 'node:assert/strict';
import { route } from '../src/api/router.mjs';
import { deps } from '../src/api/deps.mjs';
import { config } from '../src/config.mjs';
import { Store } from '../src/store.mjs';
import { signToken } from '../src/lib/session.mjs';
import { AuditLog } from '../src/audit.mjs';
import { hashObject } from '../src/lib/hash.mjs';
import { settleIfFinal } from '../src/api/settle-policy.mjs';
import { computeVerdict } from '../src/oracle/verdict.mjs';

const A = '3kBx2h5Y2veb4hZgAJWPrr8RyQESKm5TjzF3ti1QQ4VSYLwK1G', DESK = '4DDvjwdcLmTy1Ar9FCKKPMiABrS261TvyXJGr4n4ypuuogXeFF';
process.env.DELAYDESK_STORE = 'memory';
config.sessionSecret = 'lifecycle-test-secret-lifecycle-test-secret';
const paid = [], anchored = [];
Object.assign(deps, {
  desk: () => ({ address: DESK }), deskAddress: () => DESK,
  verifyPaymentOnChain: async (tx, expect) => (tx.startsWith('aa') ? { ok: true, paid: expect.minAmount, finalized: true } : { ok: false, reason: 'underpaid' }),
  payFromDesk: async (p) => { paid.push(p); return { txHash: 'bb'.repeat(32), explorerUrl: 'x' }; },
  anchorHash: async (h) => { anchored.push(h); return { txHash: 'cc'.repeat(32), explorerUrl: 'y', hashHex: h }; },
});

const MIN = 60_000;
const mkQuote = () => {
  const terms = { flight: 'UA1', baselineKind: 'eta-at-purchase', baselineArrivalMs: Date.now() + 30 * MIN, thresholdMin: 10, payout: 20, asset: 'CCD', resolution: { taxiAllowanceMin: 8, toleranceMin: 10, minSources: 2, requireFaaCorroboration: true, noDataRefundAfterHours: 24, reviewRefundAfterHours: 6 } };
  const premium = 3.5;
  const intentHash = hashObject({ terms, account: A, premium });
  const q = { terms, termsHash: hashObject(terms), intentHash, account: A, premium, payout: 20, loading: 1.15, asset: 'CCD', payTo: DESK, flight: { flight: 'UA1', callsign: 'UAL1' },
    route: { origin: { iata: 'ORD', lat: 41.97, lon: -87.9 }, destination: { iata: 'DEN', lat: 39.86, lon: -104.67 } }, forecast: { forecasterId: 'faa-aware-v0', probability: 0.3 }, comparison: { forecasterId: 'baseline-const-v0', probability: 0.4 } };
  return { q, token: signToken({ kind: 'quote', q }, 300) };
};
const hdr = (tx) => ({ 'x-payment': Buffer.from(JSON.stringify({ txHash: tx })).toString('base64') });
const call = (m, p, b = {}, h = {}) => route({ method: m, path: p, body: b, headers: h, query: {} });

test('purchase: 402 challenge, bad payment rejected, good payment issues a policy once and anchors the terms', async () => {
  const { token } = mkQuote();
  const ch = await call('POST', '/api/policy', { token });
  assert.equal(ch.status, 402);
  assert.equal(ch.body.accepts[0].payTo, DESK);
  assert.equal((await call('POST', '/api/policy', { token }, hdr('11'.repeat(32)))).status, 402);
  const ok = await call('POST', '/api/policy', { token }, hdr('aa'.repeat(32)));
  assert.equal(ok.status, 201);
  assert.equal(ok.body.status, 'ACTIVE');
  assert.equal(ok.body.termsAnchor.txHash, 'cc'.repeat(32));
  assert.equal(anchored.at(-1), ok.body.termsHash);
  assert.equal((await call('POST', '/api/policy', { token }, hdr('aa'.repeat(32)))).status, 409);
});

test('forged quote token (changed premium) is rejected before any payment check', async () => {
  const { token } = mkQuote();
  const [body, mac] = token.split('.');
  const o = JSON.parse(Buffer.from(body, 'base64url')); o.q.premium = 0.01;
  const forged = Buffer.from(JSON.stringify(o)).toString('base64url') + '.' + mac;
  assert.equal((await call('POST', '/api/policy', { token: forged }, hdr('aa'.repeat(32)))).status, 400);
});

function activePolicy(store, over = {}) {
  const { q } = mkQuote();
  const p = { id: crypto.randomUUID(), flight: q.flight, route: q.route, account: A, terms: q.terms, termsHash: q.termsHash, premium: q.premium, payout: q.payout, asset: 'CCD', status: 'ACTIVE', payment: { txHash: 'x' }, ...over };
  store.data.policies.push(p);
  store.data.forecasts.push({ policyId: p.id, forecasterId: 'faa-aware-v0', ownerRef: DESK, probability: 0.3, outcome: null });
  return p;
}
const evidence = (p, sources, nowMs) => { const verdict = computeVerdict({ terms: p.terms, obs: { sources }, nowMs }); return { verdict, evidenceHash: hashObject({ id: p.id, verdict }), bundle: { evaluatedAt: new Date(nowMs).toISOString() } }; };

test('settlement: a delay pays the traveller from the desk, anchors evidence, scores the forecast, logs the audit chain', async () => {
  paid.length = 0;
  const store = new Store(); const p = activePolicy(store);
  const base = p.terms.baselineArrivalMs, late = (m) => ({ touchdownMs: base + m * MIN - 8 * MIN });
  const r = await settleIfFinal(store, p, evidence(p, [{ source: 'opensky', ...late(25) }, { source: 'adsb-lol', ...late(27) }], base + 40 * MIN));
  assert.equal(r.settled, true);
  assert.equal(p.status, 'DELAYED');
  assert.deepEqual([paid[0].to, paid[0].amount], [A, 20]);
  assert.equal(p.settlement.evidenceAnchor.txHash, 'cc'.repeat(32));
  assert.equal(store.data.forecasts[0].outcome, true);
  assert.equal(new AuditLog(store).verify().ok, true);
  assert.equal((await settleIfFinal(store, p, evidence(p, [], base))).settled, false, 'idempotent: no double payout');
  assert.equal(paid.length, 1);
});

test('settlement: on-time pays nothing; no-data refunds the premium; a failing payout is retried, not lost', async () => {
  paid.length = 0;
  const s1 = new Store(), p1 = activePolicy(s1), b1 = p1.terms.baselineArrivalMs;
  await settleIfFinal(s1, p1, evidence(p1, [{ source: 'opensky', touchdownMs: b1 - 10 * MIN }, { source: 'adsb-lol', touchdownMs: b1 - 9 * MIN }], b1 + MIN));
  assert.equal(p1.status, 'ON_TIME'); assert.equal(paid.length, 0); assert.equal(s1.data.forecasts[0].outcome, false);

  const s2 = new Store(), p2 = activePolicy(s2);
  await settleIfFinal(s2, p2, evidence(p2, [], p2.terms.baselineArrivalMs + 25 * 3600e3));
  assert.equal(p2.status, 'NO_DATA'); assert.deepEqual([paid[0].amount], [p2.premium]);

  const s3 = new Store(), p3 = activePolicy(s3), real = deps.payFromDesk;
  deps.payFromDesk = async () => { throw new Error('insufficient funds'); };
  const b3 = p3.terms.baselineArrivalMs;
  await settleIfFinal(s3, p3, evidence(p3, [{ source: 'opensky', touchdownMs: b3 + 20 * MIN }, { source: 'adsb-lol', touchdownMs: b3 + 21 * MIN }], b3 + 40 * MIN));
  deps.payFromDesk = real;
  assert.equal(p3.status, 'SETTLEMENT_PENDING');
  const { retryPending } = await import('../src/api/settle-policy.mjs');
  assert.equal(await retryPending(s3), 1);
  assert.equal(p3.status, 'DELAYED');
});
