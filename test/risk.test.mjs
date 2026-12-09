import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkCapacity, solvencyView, economics } from '../src/risk.mjs';
import { Store, ConflictError } from '../src/store.mjs';
import { settleIfFinal } from '../src/api/settle-policy.mjs';
import { deps } from '../src/api/deps.mjs';
import { computeVerdict } from '../src/oracle/verdict.mjs';
import { config } from '../src/config.mjs';

const A = '3kBx2h5Y2veb4hZgAJWPrr8RyQESKm5TjzF3ti1QQ4VSYLwK1G', B = '4DDvjwdcLmTy1Ar9FCKKPMiABrS261TvyXJGr4n4ypuuogXeFF';
const pol = (o = {}) => ({ id: crypto.randomUUID(), account: A, status: 'ACTIVE', payout: 20, premium: 4, route: { destination: { iata: 'ORD' } }, ...o });
const store = (...ps) => { const s = new Store(); s.data.policies.push(...ps); return s; };
const cap = (s, o = {}) => checkCapacity({ store: s, balanceCcd: 1000, destination: 'DEN', account: B, payout: 20, etaMinutes: 30, ...o });

test('capacity: allows a normal purchase, enforces the cutoff, wallet, airport and exposure limits', () => {
  assert.equal(cap(store()).ok, true);
  assert.equal(cap(store(), { etaMinutes: 5 }).code, 'cutoff');
  assert.equal(cap(store(pol(), pol(), pol()), { account: A }).code, 'wallet_limit');
  assert.equal(cap(store(...Array.from({ length: 4 }, () => pol({ account: 'x' + Math.random() }))), { destination: 'ORD' }).code, 'airport_limit');
  assert.equal(cap(store(pol({ payout: 590 })), { balanceCcd: 1000 }).code, 'exposure_cap');   // 590 + 20 > 60% of 1000
  assert.equal(cap(store(), { balanceCcd: null }).code, 'no_balance');
  assert.equal(cap(store(), { balanceCcd: 60 }).code, 'reserve_floor');
});

test('solvency view: worst case, coverage ratio, per-airport concentration and loss ratio', () => {
  const s = store(pol(), pol({ payout: 30 }), pol({ status: 'DELAYED', premium: 5 }), pol({ status: 'ON_TIME', premium: 5 }));
  s.data.settlements.push({ kind: 'payout', amount: 20, executed: true }, { kind: 'none', amount: 0, executed: true });
  const v = solvencyView(s, 500);
  assert.equal(v.openExposure, 50); assert.equal(v.worstCaseBalance, 450); assert.equal(v.coverageRatio, 10);
  assert.equal(v.byAirport[0].airport, 'ORD'); assert.equal(v.byAirport[0].policies, 2);
  assert.equal(economics(s).lossRatio, 2);   // 20 paid out against 10 of closed premiums
});

// A fake Upstash: one key/value map with the same compare-and-set semantics as the Lua script.
function fakeRedis() {
  const kv = new Map();
  globalThis.fetch = async (url, { body }) => {
    const cmd = JSON.parse(body); let result = null;
    if (cmd[0] === 'GET') result = kv.get(cmd[1]) ?? null;
    if (cmd[0] === 'EVAL') { const [, , , k, vk, ver, val] = cmd; if (Number(kv.get(vk) ?? 0) !== Number(ver)) result = 0; else { kv.set(k, val); kv.set(vk, String(Number(kv.get(vk) ?? 0) + 1)); result = 1; } }
    return { ok: true, json: async () => ({ result }) };
  };
}

test('storage: a stale writer gets ConflictError instead of silently overwriting a newer write', async () => {
  fakeRedis(); config.redis = { url: 'http://fake', token: 't' };
  const a = await Store.load(), b = await Store.load();
  a.data.policies.push(pol({ id: 'first' })); await a.save();
  b.data.policies.push(pol({ id: 'second' }));
  await assert.rejects(() => b.save(), ConflictError);
  const c = await Store.load();
  assert.deepEqual(c.data.policies.map((p) => p.id), ['first']);   // nothing lost, nothing clobbered
});

test('settlement claim: two workers racing on one policy pay it exactly once', async () => {
  fakeRedis(); config.redis = { url: 'http://fake', token: 't' };
  const paid = [];
  Object.assign(deps, { desk: () => ({ address: B }), payFromDesk: async (p) => { paid.push(p); return { txHash: 'bb'.repeat(32), explorerUrl: 'x' }; }, anchorHash: async () => ({ txHash: 'cc'.repeat(32), explorerUrl: 'y' }) });
  const seed = await Store.load();
  const base = Date.now() + 1000;
  const p = pol({ terms: { baselineArrivalMs: base, thresholdMin: 10, resolution: { taxiAllowanceMin: 8, toleranceMin: 10, minSources: 2, requireFaaCorroboration: true, noDataRefundAfterHours: 24, reviewRefundAfterHours: 6 } }, termsHash: 'h', asset: 'CCD' });
  seed.data.policies.push(p); await seed.save();
  const late = (m) => ({ touchdownMs: base + m * 60_000 - 8 * 60_000 });
  const ev = (pp) => { const verdict = computeVerdict({ terms: pp.terms, obs: { sources: [{ source: 'a', ...late(30) }, { source: 'b', ...late(31) }] }, nowMs: base + 3600e3 }); return { verdict, evidenceHash: 'e'.repeat(64), bundle: { evaluatedAt: 'now' } }; };
  const w1 = await Store.load(), w2 = await Store.load();
  const results = await Promise.allSettled([w1, w2].map((w) => { const pp = w.data.policies[0]; return settleIfFinal(w, pp, ev(pp)); }));
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(results.filter((r) => r.status === 'rejected' && r.reason instanceof ConflictError).length, 1);
  assert.equal(paid.length, 1);
});
