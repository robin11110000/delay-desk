import { runForecast } from './forecaster/forecaster.mjs';

export const PAYOUT = 50;      // EUDemo paid if delay >= threshold
export const LOADING = 1.15;   // underwriter margin over the forecast fair price

/** Fair price = P(delay) * payout, plus loading. Probability comes from a forecaster agent. */
export function quote({ thresholdMin, snap, forecasterId = 'faa-aware-v0' }) {
  const features = { thresholdMin, originDelayMin: snap.faa?.origin ?? 0, destDelayMin: snap.faa?.destination ?? 0, destClosed: snap.faa?.destination === Infinity, etaSlackMin: null };
  const f = runForecast(forecasterId, { ...features, destDelayMin: Number.isFinite(features.destDelayMin) ? features.destDelayMin : 0 });
  const premium = Math.max(1, Math.round(f.probability * PAYOUT * LOADING * 100) / 100);
  return { forecast: f, payout: PAYOUT, premium, loading: LOADING };
}
