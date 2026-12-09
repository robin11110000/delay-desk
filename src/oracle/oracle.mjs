import { fetchFaa, faaSeverity } from '../data/faa.mjs';
import { findByCallsign } from '../data/opensky.mjs';
import { routeFor } from '../data/adsbdb.mjs';
import { scheduleFor } from '../data/aerodatabox.mjs';
import { parseFlight } from '../lib/airlines.mjs';
import { haversineKm } from '../lib/geo.mjs';
import { computeVerdict } from './verdict.mjs';
import { hashObject } from '../lib/hash.mjs';

/** Live snapshot used to quote a policy and to feed forecasters. */
export async function snapshot(flightInput) {
  const f = parseFlight(flightInput);
  if (!f) return { error: 'unrecognised flight; try e.g. UA1234 or UAL1234' };
  const [route, live, faa] = await Promise.all([routeFor(f.callsign).catch(() => null), findByCallsign(f.callsign).catch((e) => ({ error: e.message })), fetchFaa().catch(() => null)]);
  const dest = route?.destination, org = route?.origin;
  const st = live?.state;
  let etaMin = null, distKm = null;
  if (st && dest && !st.onGround && st.velocityMs > 50) {
    distKm = haversineKm(st.lat, st.lon, dest.lat, dest.lon);
    etaMin = Math.round((distKm * 1000) / st.velocityMs / 60);
  }
  const code = (a) => (a?.iata && a.iata.length === 3 ? a.iata : null);
  return {
    flight: f, route, airborne: !!st && !st.onGround, position: st ? { lat: st.lat, lon: st.lon, altM: st.geoAltM, speedMs: st.velocityMs } : null,
    distanceToDestKm: distKm && Math.round(distKm), etaMinutes: etaMin,
    faa: { updated: faa?.updated ?? null, origin: faa && code(org) ? faaSeverity(faa, code(org)) : null, destination: faa && code(dest) ? faaSeverity(faa, code(dest)) : null },
    sources: { opensky: live?.fetchedAt ?? null, faa: faa?.fetchedAt ?? null, adsbdb: route ? 'ok' : 'no route' },
  };
}

/**
 * Builds an evidence bundle and verdict for a policy. The bundle is canonicalised and hashed; that hash is
 * what the oracle anchors with register_data, so anyone can re-fetch the bundle and check it matches.
 */
export async function resolvePolicy(policy, { nowMs = Date.now(), touchdown = null, schedule = null } = {}) {
  const f = policy.flight;
  const dateLocal = new Date(policy.terms.scheduledArrivalMs).toISOString().slice(0, 10);
  const sched = schedule ?? (await scheduleFor(f.flight, dateLocal).catch(() => null));
  const faa = await fetchFaa().catch(() => null);
  const dest = policy.route?.destination?.iata;
  const obs = {
    adsb: touchdown ? { touchdownMs: touchdown.touchdownMs, uncertaintyMs: touchdown.uncertaintyMs } : undefined,
    schedule: sched ? { actualTouchdownMs: sched.actualArrivalMs ? sched.actualArrivalMs - 8 * 60_000 : undefined, status: sched.status } : undefined,
    faaDestSeverityMin: faa && dest ? Math.min(faaSeverity(faa, dest), 999) : 0,
  };
  const verdict = computeVerdict({ terms: policy.terms, obs, nowMs });
  const bundle = { policyId: policy.id, termsHash: policy.termsHash, evaluatedAt: new Date(nowMs).toISOString(), observations: obs, verdict };
  return { bundle, evidenceHash: hashObject(bundle), verdict };
}
