/**
 * Pure verdict logic. Everything the rules depend on is in `terms` (which are hashed and anchored when the policy is
 * issued), so a verdict can be re-derived by anyone from the evidence.
 *
 * terms: { baselineArrivalMs, thresholdMin, resolution:{ taxiAllowanceMin, toleranceMin, minSources,
 *          requireFaaCorroboration, noDataRefundAfterHours, reviewRefundAfterHours } }
 * obs:   { sources: [{ source, touchdownMs }], status?: 'Canceled'..., faaDestSeverityMin?: number }
 * baselineArrivalMs is the predicted ARRIVAL (touchdown + taxi allowance) recorded when the policy was issued.
 */
export const STATES = ['PENDING', 'DELAYED', 'ON_TIME', 'CANCELLED', 'REVIEW', 'NO_DATA'];
export const FINAL_STATES = ['DELAYED', 'ON_TIME', 'CANCELLED', 'NO_DATA'];
const round1 = (x) => Math.round(x * 10) / 10;

export function computeVerdict({ terms, obs, nowMs = Date.now() }) {
  const r = terms.resolution;
  const base = terms.baselineArrivalMs;
  const taxi = (r.taxiAllowanceMin ?? 8) * 60_000;
  const minSources = r.minSources ?? 2, tol = r.toleranceMin ?? 10;
  const measurements = (obs.sources || []).filter((s) => s.touchdownMs).map((s) => ({ source: s.source, inferred: !!s.inferred, arrivalMs: s.touchdownMs + taxi, delayMin: round1((s.touchdownMs + taxi - base) / 60_000) }));
  const out = { measurements, thresholdMin: terms.thresholdMin };

  if (obs.status && /cancel/i.test(obs.status)) return { ...out, state: 'CANCELLED', delayMinutes: null, reason: 'flight reported cancelled' };

  const noData = nowMs > base + (r.noDataRefundAfterHours ?? 24) * 3_600_000;
  const reviewExpired = nowMs > base + (r.reviewRefundAfterHours ?? 6) * 3_600_000;
  if (measurements.length === 0) {
    return noData ? { ...out, state: 'NO_DATA', delayMinutes: null, reason: `no arrival observed within ${r.noDataRefundAfterHours ?? 24}h: premium refunded` }
                  : { ...out, state: 'PENDING', delayMinutes: null, reason: 'flight has not been observed arriving yet' };
  }
  const review = (reason, delayMinutes = null) => reviewExpired
    ? { ...out, state: 'NO_DATA', delayMinutes: null, reason: `${reason}; still unresolved after ${r.reviewRefundAfterHours ?? 6}h so the premium is refunded` }
    : { ...out, state: 'REVIEW', delayMinutes, reason };

  if (measurements.length < minSources) return review(`policy needs ${minSources} independent sources, ${measurements.length} observed so far`);
  const arr = measurements.map((m) => m.arrivalMs);
  const gap = (Math.max(...arr) - Math.min(...arr)) / 60_000;
  if (gap > tol) return review(`sources disagree by ${round1(gap)} min (tolerance ${tol})`);
  const delayMinutes = round1((arr.reduce((a, b) => a + b, 0) / arr.length - base) / 60_000);
  if (delayMinutes < terms.thresholdMin) return { ...out, state: 'ON_TIME', delayMinutes, reason: `arrived ${delayMinutes} min vs predicted, below the ${terms.thresholdMin} min threshold` };
  if (r.requireFaaCorroboration && measurements.length < 2 && !(obs.faaDestSeverityMin > 0)) return review('single-source delay without FAA corroboration', delayMinutes);
  return { ...out, state: 'DELAYED', delayMinutes, reason: `arrived ${delayMinutes} min after the prediction, meeting the ${terms.thresholdMin} min threshold` };
}
