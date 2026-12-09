/** Brier score for one binary forecast: (p - outcome)^2. Lower is better; always-0.5 scores 0.25. */
export const brier = (p, outcome) => (p - (outcome ? 1 : 0)) ** 2;

/**
 * Leaderboard from settled forecasts, rolled up per verified owner so that abandoning losing
 * agents cannot improve an owner's record: every agent an owner registered counts.
 * forecasts: [{ forecasterId, ownerRef, probability, outcome:boolean|null, demo?:boolean }]
 */
export function leaderboard(forecasts) {
  const byOwner = new Map();
  for (const f of forecasts) {
    const o = byOwner.get(f.ownerRef) || { ownerRef: f.ownerRef, agents: new Set(), made: 0, settled: 0, brierSum: 0, demoOnly: true };
    o.agents.add(f.forecasterId);
    o.made++;
    if (!f.demo) o.demoOnly = false;
    if (f.outcome === true || f.outcome === false) { o.settled++; o.brierSum += brier(f.probability, f.outcome); }
    byOwner.set(f.ownerRef, o);
  }
  return [...byOwner.values()]
    .map((o) => ({ ownerRef: o.ownerRef, agents: [...o.agents], predictions: o.made, settled: o.settled, meanBrier: o.settled ? Math.round((o.brierSum / o.settled) * 1000) / 1000 : null, demoOnly: o.demoOnly }))
    .sort((a, b) => (a.meanBrier ?? 9) - (b.meanBrier ?? 9));
}

/** Reliability buckets for a calibration chart: predicted vs observed frequency. */
export function calibration(forecasts, buckets = 5) {
  const out = Array.from({ length: buckets }, (_, i) => ({ lo: i / buckets, hi: (i + 1) / buckets, n: 0, hits: 0, meanP: 0 }));
  for (const f of forecasts) {
    if (f.outcome !== true && f.outcome !== false) continue;
    const i = Math.min(buckets - 1, Math.floor(f.probability * buckets));
    out[i].n++; out[i].hits += f.outcome ? 1 : 0; out[i].meanP += f.probability;
  }
  return out.map((b) => ({ ...b, meanP: b.n ? b.meanP / b.n : null, observed: b.n ? b.hits / b.n : null }));
}
