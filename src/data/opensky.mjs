import { getJson } from '../lib/http.mjs';

// OpenSky anonymous API: live aircraft states. No key. Historical flights need an account (403 anonymously).
const US_BOX = 'lamin=24&lomin=-125&lamax=50&lomax=-66';
const WORLD = '';

export function mapState(s) {
  return {
    icao24: s[0], callsign: (s[1] || '').trim(), country: s[2], timePosition: s[3], lastContact: s[4],
    lon: s[5], lat: s[6], baroAltM: s[7], onGround: s[8], velocityMs: s[9], trackDeg: s[10], vertRateMs: s[11], geoAltM: s[13],
  };
}

export async function fetchStates({ box = US_BOX } = {}) {
  const url = `https://opensky-network.org/api/states/all${box ? '?' + box : WORLD}`;
  const d = await getJson(url, { ttlMs: 15_000, timeoutMs: 30_000 });
  return { fetchedAt: new Date().toISOString(), time: d.time, states: (d.states || []).map(mapState) };
}

export async function findByCallsign(callsign, opts) {
  const all = await fetchStates(opts);
  const state = all.states.find((s) => s.callsign === callsign) || null;
  return { source: 'opensky-states', fetchedAt: all.fetchedAt, time: all.time, state };
}

/** Airborne callsigns for a carrier prefix, e.g. 'UAL' (used for the demo flight picker). */
export async function airborneByPrefix(prefix, limit = 12, opts) {
  const all = await fetchStates(opts);
  return all.states.filter((s) => s.callsign.startsWith(prefix) && !s.onGround).slice(0, limit);
}
