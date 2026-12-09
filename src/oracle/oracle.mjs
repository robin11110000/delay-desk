import { fetchFaa, faaSeverity } from '../data/faa.mjs';
import { fetchStates } from '../data/opensky.mjs';
import { byCallsign, nearPoint } from '../data/adsblol.mjs';
import { routeFor } from '../data/adsbdb.mjs';
import { parseFlight } from '../lib/airlines.mjs';
import { haversineKm } from '../lib/geo.mjs';
import { computeVerdict } from './verdict.mjs';
import { detectTouchdown } from './touchdown.mjs';
import { hashObject } from '../lib/hash.mjs';

const TAXI_MIN = 8;

/** Predicted time to touchdown from position and ground speed; slower effective speed on the final approach. */
export function etaMinutes(distKm, speedMs) {
  if (!distKm || !speedMs || speedMs < 60) return null;
  const effective = distKm < 120 ? speedMs * 0.72 : speedMs * 0.95;
  return Math.max(1, Math.round((distKm * 1000) / effective / 60));
}

/** Live snapshot used to quote a policy and feed forecasters. Prefers adsb.lol, falls back to OpenSky. */
export async function snapshot(flightInput) {
  const f = parseFlight(flightInput);
  if (!f) return { error: 'unrecognised flight; try e.g. UA1234 or UAL1234' };
  const [route, lol, faa] = await Promise.all([routeFor(f.callsign).catch(() => null), byCallsign(f.callsign).catch(() => null), fetchFaa().catch(() => null)]);
  let st = lol?.state, source = 'adsb-lol';
  if (!st) {
    const os = await fetchStates().then((a) => a.states.find((s) => s.callsign === f.callsign)).catch(() => null);
    if (os) { st = { lat: os.lat, lon: os.lon, onGround: !!os.onGround, altM: os.geoAltM ?? 0, speedMs: os.velocityMs }; source = 'opensky'; }
  }
  const dest = route?.destination, org = route?.origin;
  let distKm = null, eta = null;
  if (st && dest && !st.onGround) { distKm = haversineKm(st.lat, st.lon, dest.lat, dest.lon); eta = etaMinutes(distKm, st.speedMs); }
  const code = (a) => (a?.iata && a.iata.length === 3 ? a.iata : null);
  return {
    flight: f, route, airborne: !!st && !st.onGround, source, position: st ? { lat: st.lat, lon: st.lon, altM: st.altM, speedMs: st.speedMs } : null,
    distanceToDestKm: distKm && Math.round(distKm), etaMinutes: eta,
    faa: { updated: faa?.updated ?? null, origin: faa && code(org) ? faaSeverity(faa, code(org)) : null, destination: faa && code(dest) ? faaSeverity(faa, code(dest)) : null },
    fetchedAt: new Date().toISOString(),
  };
}

const HUBS = [[41.98, -87.9], [33.64, -84.43], [32.9, -97.04], [39.86, -104.67], [40.64, -73.78], [33.94, -118.41], [37.62, -122.38], [25.8, -80.29]];

/** Currently airborne airline flights with a known route, soonest arrival first. */
export async function liveFlights({ minEtaMin = 12, maxEtaMin = 150, limit = 12 } = {}) {
  const hubs = HUBS.sort(() => Math.random() - 0.5).slice(0, 4);
  const lists = await Promise.all(hubs.map(([la, lo]) => nearPoint(la, lo, 220).catch(() => [])));
  const seen = new Set(), cands = [];
  for (const a of lists.flat()) {
    if (a.onGround || !a.speedMs || a.speedMs < 90 || a.altM < 300 || seen.has(a.callsign)) continue;
    const f = parseFlight(a.callsign); if (!f) continue;
    seen.add(a.callsign); cands.push({ a, f });
  }
  const withRoutes = await Promise.all(cands.slice(0, 40).map(async ({ a, f }) => ({ a, f, r: await routeFor(f.callsign).catch(() => null) })));
  const out = [];
  for (const { a, f, r } of withRoutes) {
    if (!r?.origin || !r?.destination) continue;
    const d = haversineKm(a.lat, a.lon, r.destination.lat, r.destination.lon);
    const eta = etaMinutes(d, a.speedMs);
    if (!eta || eta < minEtaMin || eta > maxEtaMin) continue;
    out.push({ flight: f.flight, callsign: f.callsign, airline: r.airline, origin: r.origin.iata, originCity: r.origin.city, destination: r.destination.iata, destinationCity: r.destination.city, distanceKm: Math.round(d), etaMinutes: eta, altM: a.altM });
  }
  return out.sort((x, y) => x.etaMinutes - y.etaMinutes).slice(0, limit);
}

/** Records one sample per source for an ACTIVE policy's aircraft. `os` is an optional prefetched OpenSky snapshot. */
export async function sampleForPolicy(store, policy, osStates = null) {
  const tracks = (store.data.tracks[policy.id] ||= { 'adsb-lol': [], opensky: [] });
  const t = Date.now();
  const push = (src, s) => { if (!s || s.lat == null) return false; tracks[src].push({ t, lat: s.lat, lon: s.lon, onGround: !!s.onGround, altM: s.altM ?? 0 }); if (tracks[src].length > 300) tracks[src].shift(); return true; };
  let n = 0;
  const lol = await byCallsign(policy.flight.callsign).catch(() => null);
  if (push('adsb-lol', lol?.state)) n++;
  const os = osStates?.find((s) => s.callsign === policy.flight.callsign);
  if (os && push('opensky', { lat: os.lat, lon: os.lon, onGround: os.onGround, altM: os.geoAltM ?? 0 })) n++;
  return n;
}

/** Builds the evidence bundle and verdict for a policy from the recorded tracks. */
export async function resolvePolicy(store, policy, { nowMs = Date.now() } = {}) {
  const dest = policy.route?.destination;
  const tracks = store.data.tracks[policy.id] || {};
  const sources = [];
  for (const [src, samples] of Object.entries(tracks)) {
    const td = dest && detectTouchdown(samples, dest, { nowMs });
    if (td) sources.push({ source: src, touchdownMs: td.touchdownMs, uncertaintyMs: td.uncertaintyMs, inferred: td.inferred });
  }
  const faa = await fetchFaa().catch(() => null);
  const code = dest?.iata;
  const obs = { sources, faaDestSeverityMin: faa && code ? Math.min(faaSeverity(faa, code), 999) : 0 };
  const verdict = computeVerdict({ terms: policy.terms, obs, nowMs });
  const bundle = { policyId: policy.id, termsHash: policy.termsHash, evaluatedAt: new Date(nowMs).toISOString(), observations: obs, sampleCounts: Object.fromEntries(Object.entries(tracks).map(([k, v]) => [k, v.length])), verdict };
  return { bundle, evidenceHash: hashObject(bundle), verdict };
}
export { TAXI_MIN };
