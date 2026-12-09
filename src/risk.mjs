import { config } from './config.mjs';

const OPEN = ['ACTIVE', 'SETTLING', 'SETTLEMENT_PENDING'];
const isOpen = (p) => OPEN.includes(p.status);

/** Everything the desk could owe right now if every open policy paid out. */
export function exposure(store) {
  const open = store.data.policies.filter(isOpen);
  const byAirport = {};
  for (const p of open) { const a = p.route?.destination?.iata ?? '?'; (byAirport[a] ||= { policies: 0, exposure: 0 }); byAirport[a].policies++; byAirport[a].exposure += p.payout; }
  return { openPolicies: open.length, openExposure: open.reduce((s, p) => s + p.payout, 0), byAirport };
}

/** Realised economics from settled policies: premium income against payouts and refunds. */
export function economics(store) {
  const ps = store.data.policies;
  const premiums = ps.reduce((s, p) => s + p.premium, 0);
  const settled = store.data.settlements.filter((s) => s.executed);
  const payouts = settled.filter((s) => s.kind === 'payout').reduce((s, x) => s + x.amount, 0);
  const refunds = settled.filter((s) => s.kind === 'refund').reduce((s, x) => s + x.amount, 0);
  const closed = ps.filter((p) => !isOpen(p));
  const closedPremiums = closed.reduce((s, p) => s + p.premium, 0);
  return { policiesSold: ps.length, premiums, payouts, refunds, netResult: premiums - payouts - refunds - ps.filter(isOpen).reduce((s, p) => s + p.premium, 0),
    lossRatio: closedPremiums > 0 ? payouts / closedPremiums : null };
}

/** Can the desk safely take one more policy? Returns { ok, reason?, code? }. */
export function checkCapacity({ store, balanceCcd, destination, account, payout, etaMinutes }) {
  const r = config.risk, ex = exposure(store);
  if (etaMinutes != null && etaMinutes < r.minEtaMin) return { ok: false, code: 'cutoff', reason: `purchases close ${r.minEtaMin} minutes before the predicted landing (this flight lands in ${etaMinutes})` };
  const mine = store.data.policies.filter((p) => isOpen(p) && p.account === account).length;
  if (mine >= r.maxPerWallet) return { ok: false, code: 'wallet_limit', reason: `you already hold ${mine} open policies (limit ${r.maxPerWallet}); wait for one to settle` };
  const here = ex.byAirport[destination]?.policies ?? 0;
  if (here >= r.maxPerAirport) return { ok: false, code: 'airport_limit', reason: `the desk already covers ${here} open flights into ${destination} (limit ${r.maxPerAirport}); weather at one airport delays many flights at once, so exposure there is capped` };
  if (balanceCcd == null) return { ok: false, code: 'no_balance', reason: 'the desk balance could not be read, so it cannot prove it can pay claims right now' };
  const after = ex.openExposure + payout;
  if (after > balanceCcd * r.maxExposureRatio) return { ok: false, code: 'exposure_cap', reason: `open payouts would be ${after} ${config.asset.kind === 'CCD' ? 'CCD' : ''} against a desk balance of ${balanceCcd.toFixed(1)}; the cap is ${Math.round(r.maxExposureRatio * 100)}% of balance` };
  if (balanceCcd - after < r.reserveFloorCcd) return { ok: false, code: 'reserve_floor', reason: 'the desk would fall below its minimum reserve if all open policies paid out' };
  return { ok: true };
}

export function solvencyView(store, balanceCcd) {
  const ex = exposure(store), ec = economics(store), r = config.risk;
  return {
    balance: balanceCcd, openPolicies: ex.openPolicies, openExposure: ex.openExposure, worstCaseBalance: balanceCcd == null ? null : balanceCcd - ex.openExposure,
    coverageRatio: ex.openExposure > 0 && balanceCcd != null ? balanceCcd / ex.openExposure : null,
    capacityLeft: balanceCcd == null ? null : Math.max(0, balanceCcd * r.maxExposureRatio - ex.openExposure),
    byAirport: Object.entries(ex.byAirport).map(([airport, v]) => ({ airport, ...v })).sort((a, b) => b.exposure - a.exposure),
    economics: ec, limits: { ...r },
  };
}
