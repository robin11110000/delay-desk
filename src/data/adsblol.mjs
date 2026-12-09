import { getJson } from '../lib/http.mjs';

// adsb.lol: community ADS-B network, free, no key. A different receiver network from OpenSky, so the two are
// independent observations of the same aircraft.
export const mapAc = (a) => ({
  callsign: (a.flight || '').trim(), lat: a.lat, lon: a.lon,
  onGround: a.alt_baro === 'ground', altM: typeof a.alt_baro === 'number' ? Math.round(a.alt_baro * 0.3048) : 0,
  speedMs: a.gs != null ? a.gs * 0.514444 : null, trackDeg: a.track ?? null, seenPosS: a.seen_pos ?? null, reg: a.r, type: a.t,
});

export async function byCallsign(callsign) {
  const d = await getJson(`https://api.adsb.lol/v2/callsign/${encodeURIComponent(callsign)}`, { ttlMs: 10_000, timeoutMs: 15_000 });
  const a = (d.ac || []).find((x) => x.lat != null);
  return { source: 'adsb-lol', fetchedAt: new Date().toISOString(), state: a ? mapAc(a) : null };
}

/** Aircraft within radiusNm of a point (max 250). */
export async function nearPoint(lat, lon, radiusNm = 200) {
  const d = await getJson(`https://api.adsb.lol/v2/point/${lat}/${lon}/${radiusNm}`, { ttlMs: 20_000, timeoutMs: 20_000 });
  return (d.ac || []).filter((a) => a.lat != null).map(mapAc);
}
