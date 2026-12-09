// Two deliberately simple, transparent forecasters. They exist so the leaderboard, anchoring and scoring pipeline are real
// and so two agents can be compared on the same outcomes. Replace with models trained on historical data for production.
const sigmoid = (x) => 1 / (1 + Math.exp(-x));
const clamp = (p) => Math.min(0.95, Math.max(0.03, p));
/** Prior chance an arrival slips past its purchase-time prediction by at least X minutes. */
const prior = (x) => clamp(0.55 * Math.exp(-x / 14));

/** features: { thresholdMin, originDelayMin, destDelayMin, destClosed } */
export const FORECASTERS = {
  'baseline-const-v0': {
    name: 'Baseline (prior only)',
    description: 'Ignores live conditions. A benchmark any real model should beat.',
    predict: ({ thresholdMin }) => prior(thresholdMin),
  },
  'faa-aware-v0': {
    name: 'FAA-aware heuristic',
    description: 'The prior shifted by live FAA delays at the destination and origin; near certain if the destination is closed.',
    predict: ({ thresholdMin, originDelayMin = 0, destDelayMin = 0, destClosed = false }) => {
      if (destClosed) return 0.95;
      const p = prior(thresholdMin);
      const logit = Math.log(p / (1 - p)) + 0.03 * Math.min(originDelayMin, 120) + 0.045 * Math.min(destDelayMin, 120);
      return clamp(sigmoid(logit));
    },
  },
};

export function runForecast(id, features) {
  const f = FORECASTERS[id];
  if (!f) throw new Error(`unknown forecaster ${id}`);
  return { forecasterId: id, probability: Math.round(f.predict(features) * 1000) / 1000, features, modelVersion: id };
}
