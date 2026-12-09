import { haversineKm } from '../lib/geo.mjs';

/**
 * Detects touchdown from ADS-B samples [{t(ms), lat, lon, onGround, altM}] for ONE source.
 *  - Normal case: first on-ground sample near the destination that follows an airborne sample; the time is the midpoint,
 *    the uncertainty half the gap.
 *  - Coverage-loss case (`nowMs` given): the last sample is airborne, low and near the destination and nothing has been
 *    heard since; ADS-B coverage usually ends at touchdown, so the aircraft is treated as landed (flagged `inferred`).
 * Returns null when the track never shows a landing near the destination.
 */
export function detectTouchdown(samples, dest, { radiusKm = 15, nowMs = null, lowAltM = 800, silenceMs = 4 * 60_000 } = {}) {
  const s = [...samples].sort((a, b) => a.t - b.t);
  for (let i = 1; i < s.length; i++) {
    const prev = s[i - 1], cur = s[i];
    if (!prev.onGround && cur.onGround && haversineKm(cur.lat, cur.lon, dest.lat, dest.lon) <= radiusKm) {
      return { touchdownMs: Math.round((prev.t + cur.t) / 2), uncertaintyMs: Math.round((cur.t - prev.t) / 2), samples: s.length, inferred: false };
    }
  }
  const last = s.at(-1);
  if (nowMs && last && !last.onGround && last.altM <= lowAltM && haversineKm(last.lat, last.lon, dest.lat, dest.lon) <= 8 && nowMs - last.t >= silenceMs) {
    return { touchdownMs: Math.round(last.t + 60_000), uncertaintyMs: Math.round((nowMs - last.t) / 2), samples: s.length, inferred: true };
  }
  return null;
}
