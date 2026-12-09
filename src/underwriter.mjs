import { runForecast } from './forecaster/forecaster.mjs';
import { config } from './config.mjs';

export const THRESHOLDS = [5, 10, 20, 30];

/** Fair price = P(slip) x payout, plus loading. The probability comes from the forecaster agent. */
export function quote({ thresholdMin, snap, forecasterId = 'faa-aware-v0' }) {
  const finite = (x) => (Number.isFinite(x) ? x : 0);
  const features = { thresholdMin, originDelayMin: finite(snap.faa?.origin), destDelayMin: finite(snap.faa?.destination), destClosed: snap.faa?.destination === Infinity };
  const forecast = runForecast(forecasterId, features);
  const comparison = runForecast('baseline-const-v0', features);
  const premium = Math.max(0.5, Math.round(forecast.probability * config.payout * config.loading * 100) / 100);
  return { forecast, comparison, payout: config.payout, premium, loading: config.loading };
}
