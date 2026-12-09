/**
 * Pure verdict logic. Everything the rules depend on is in `terms` (which are hashed and
 * anchored when the policy is issued), so a verdict can be re-derived by anyone from the evidence.
 *
 * terms: { scheduledArrivalMs, thresholdMin, resolution:{ taxiAllowanceMin, toleranceMin, minSources,
 *          requireFaaCorroboration, noDataRefundAfterHours } }
 * obs:   { adsb?:{touchdownMs}, schedule?:{actualTouchdownMs, status}, faaDestSeverityMin? }
 */
export const STATES = ['PENDING', 'DELAYED', 'ON_TIME', 'CANCELLED', 'REVIEW', 'NO_DATA'];

export function computeVerdict({ terms, obs, nowMs = Date.now() }) {
  const r = terms.resolution;
  const taxi = (r.taxiAllowanceMin ?? 8) * 60_000;
  const sched = terms.scheduledArrivalMs;
  const measurements = [];
  if (obs.adsb?.touchdownMs) measurements.push({ source: 'opensky-adsb', arrivalMs: obs.adsb.touchdownMs + taxi });
  if (obs.schedule?.actualTouchdownMs) measurements.push({ source: 'schedule-api', arrivalMs: obs.schedule.actualTouchdownMs + taxi });
  const base = { measurements: measurements.map((m) => ({ ...m, delayMin: round1((m.arrivalMs - sched) / 60_000) })), thresholdMin: terms.thresholdMin };

  if (obs.schedule?.status && /cancel/i.test(obs.schedule.status)) {
    return { ...base, state: 'CANCELLED', delayMinutes: null, reason: 'schedule source reports the flight cancelled' };
  }
  if (measurements.length === 0) {
    const deadline = sched + (r.noDataRefundAfterHours ?? 24) * 3_600_000;
    return nowMs > deadline
      ? { ...base, state: 'NO_DATA', delayMinutes: null, reason: `no arrival observed within ${r.noDataRefundAfterHours ?? 24}h of scheduled arrival: premium refunded` }
      : { ...base, state: 'PENDING', delayMinutes: null, reason: 'flight not yet observed arriving' };
  }
  if (measurements.length < (r.minSources ?? 2)) {
    return { ...base, state: 'REVIEW', delayMinutes: null, reason: `policy requires ${r.minSources ?? 2} independent sources, only ${measurements.length} available` };
  }
  let delay;
  if (measurements.length >= 2) {
    const [a, b] = measurements;
    const gap = Math.abs(a.arrivalMs - b.arrivalMs) / 60_000;
    if (gap > (r.toleranceMin ?? 10)) {
      return { ...base, state: 'REVIEW', delayMinutes: null, reason: `sources disagree by ${round1(gap)} min (tolerance ${r.toleranceMin ?? 10})` };
    }
    delay = (a.arrivalMs + b.arrivalMs) / 2 - sched;
  } else {
    delay = measurements[0].arrivalMs - sched;
  }
  const delayMinutes = round1(delay / 60_000);
  if (delayMinutes < terms.thresholdMin) return { ...base, state: 'ON_TIME', delayMinutes, reason: `delay ${delayMinutes} min is below the ${terms.thresholdMin} min threshold` };
  if (measurements.length === 1 && r.requireFaaCorroboration && !(obs.faaDestSeverityMin > 0)) {
    return { ...base, state: 'REVIEW', delayMinutes, reason: 'single-source delay without FAA airport-delay corroboration at the destination' };
  }
  return { ...base, state: 'DELAYED', delayMinutes, reason: `delay ${delayMinutes} min meets the ${terms.thresholdMin} min threshold` };
}

const round1 = (x) => Math.round(x * 10) / 10;
