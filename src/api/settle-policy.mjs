import { FINAL_STATES } from '../oracle/verdict.mjs';
import { deps } from './deps.mjs';
import { config } from '../config.mjs';
import { AuditLog } from '../audit.mjs';

/** Resolves a final verdict into money movement and anchors the evidence. Idempotent: only runs on ACTIVE policies. */
export async function settleIfFinal(store, policy, { evidenceHash, verdict, bundle }) {
  if (policy.status !== 'ACTIVE' || !FINAL_STATES.includes(verdict.state)) return { settled: false };
  // Claim first: persist SETTLING with a version-checked write. If another worker already claimed or changed state,
  // this throws ConflictError and nothing is paid, so a policy can never be paid twice.
  policy.status = 'SETTLING'; policy.settlingAt = Date.now();
  await store.save();
  const log = new AuditLog(store);
  const wants = verdict.state === 'DELAYED' ? { kind: 'payout', amount: policy.payout } : ['CANCELLED', 'NO_DATA'].includes(verdict.state) ? { kind: 'refund', amount: policy.premium } : null;
  policy.verdict = { ...verdict, evidenceHash, evaluatedAt: bundle.evaluatedAt };
  log.append({ actor: 'oracle', action: 'verdict', ref: policy.id, detail: { state: verdict.state, delayMinutes: verdict.delayMinutes, evidenceHash } });

  const settlement = { policyId: policy.id, state: verdict.state, kind: wants?.kind ?? 'none', amount: wants?.amount ?? 0, asset: policy.asset, evidenceHash };
  if (wants && deps.desk()) {
    try { Object.assign(settlement, await deps.payFromDesk({ to: policy.account, amount: wants.amount, memoText: `DelayDesk ${wants.kind} ${policy.id.slice(0, 8)}` })); settlement.executed = true; }
    catch (e) { settlement.executed = false; settlement.error = e.message; }
  } else settlement.executed = !wants;
  if (deps.desk()) {
    try { const a = await deps.anchorHash(evidenceHash); settlement.evidenceAnchor = { txHash: a.txHash, explorerUrl: a.explorerUrl }; store.data.anchors.push({ kind: 'evidence', ref: policy.id, hash: evidenceHash, ...a, ts: new Date().toISOString() }); }
    catch (e) { settlement.anchorError = e.message; }
  }
  policy.status = settlement.executed || !wants ? verdict.state : 'SETTLEMENT_PENDING';
  policy.settlement = settlement;
  store.data.settlements.push(settlement);
  const fc = store.data.forecasts.filter((f) => f.policyId === policy.id);
  if (['DELAYED', 'ON_TIME'].includes(verdict.state)) fc.forEach((f) => (f.outcome = verdict.state === 'DELAYED'));
  log.append({ actor: 'underwriter', action: wants ? `${wants.kind}_${settlement.executed ? 'sent' : 'failed'}` : 'no_payout', ref: policy.id, detail: { amount: settlement.amount, txHash: settlement.txHash ?? null, error: settlement.error ?? null } });
  return { settled: true, settlement };
}

/** Retry money movement for SETTLEMENT_PENDING policies (e.g. desk was briefly out of funds). */
export async function retryPending(store) {
  let n = 0;
  for (const p of store.data.policies.filter((x) => x.status === 'SETTLEMENT_PENDING')) {
    const s = p.settlement; if (!s || !deps.desk()) continue;
    try { Object.assign(s, await deps.payFromDesk({ to: p.account, amount: s.amount, memoText: `DelayDesk ${s.kind} ${p.id.slice(0, 8)}` })); s.executed = true; delete s.error; p.status = s.state; n++; }
    catch (e) { s.error = e.message; }
  }
  return n;
}
export { config };
