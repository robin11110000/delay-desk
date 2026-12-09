// Two deliberately simple, transparent forecasters. They exist so the leaderboard, anchoring and
// scoring pipeline are real. Replace with models trained on BTS on-time data for production.
const sigmoid = (x) => 1 / (1 + Math.exp(-x));
const clamp = (p) => Math.min(0.97, Math.max(0.03, p));

/** features: { thresholdMin, originDelayMin, destDelayMin, destClosed, etaSlackMin|null } */
export const FORECASTERS = {
  'baseline-const-v0': {
    name: 'Baseline (constant prior)',
    description: 'Always predicts the same prior probability. A benchmark any real model should beat.',
    predict: ({ thresholdMin }) => clamp(thresholdMin <= 30 ? 0.22 : 0.12),
  },
  'faa-aware-v0': {
    name: 'FAA-aware heuristic',
    description: 'Prior shifted by live FAA delays at origin and destination; uses live ETA slack once airborne.',
    predict: ({ thresholdMin, originDelayMin = 0, destDelayMin = 0, destClosed = false, etaSlackMin = null }) => {
      if (destClosed) return 0.95;
      if (etaSlackMin != null) return clamp(sigmoid((etaSlackMin - thresholdMin) / 8));
      const prior = thresholdMin <= 30 ? 0.22 : 0.12;
      const logit = Math.log(prior / (1 - prior)) + 0.035 * Math.min(originDelayMin, 120) + 0.045 * Math.min(destDelayMin, 120);
      return clamp(sigmoid(logit));
    },
  },
};

export function runForecast(id, features) {
  const f = FORECASTERS[id];
  if (!f) throw new Error(`unknown forecaster ${id}`);
  return { forecasterId: id, probability: Math.round(f.predict(features) * 1000) / 1000, features, modelVersion: id };
}
