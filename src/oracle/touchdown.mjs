import { haversineKm } from '../lib/geo.mjs';

/**
 * Detects touchdown from a series of ADS-B samples [{t(ms), lat, lon, onGround, altM}].
 * Touchdown = first on-ground sample within `radiusKm` of the destination that follows an airborne sample.
 * The timestamp is the midpoint between those two samples; `uncertaintyMs` is half the gap.
 * Returns null when the track never shows a landing near the destination (e.g. coverage loss).
 */
export function detectTouchdown(samples, dest, radiusKm = 15) {
  const s = [...samples].sort((a, b) => a.t - b.t);
  for (let i = 1; i < s.length; i++) {
    const prev = s[i - 1], cur = s[i];
    if (!prev.onGround && cur.onGround && haversineKm(cur.lat, cur.lon, dest.lat, dest.lon) <= radiusKm) {
      return { touchdownMs: Math.round((prev.t + cur.t) / 2), uncertaintyMs: Math.round((cur.t - prev.t) / 2), samples: s.length };
    }
  }
  return null;
}
