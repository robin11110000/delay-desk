import { fetchStates } from '../data/opensky.mjs';
import { detectTouchdown } from './touchdown.mjs';

/** Samples every ACTIVE policy's aircraft from OpenSky and stores a compact track (max 400 points). */
export async function sampleTracks(store) {
  const active = store.data.policies.filter((p) => p.status === 'ACTIVE');
  if (!active.length) return 0;
  const all = await fetchStates();
  let n = 0;
  for (const p of active) {
    const s = all.states.find((x) => x.callsign === p.flight.callsign);
    if (!s || s.lat == null) continue;
    const t = (store.data.tracks[p.id] ||= []);
    t.push({ t: (s.timePosition || s.lastContact) * 1000, lat: s.lat, lon: s.lon, onGround: !!s.onGround, altM: s.geoAltM });
    if (t.length > 400) t.shift();
    n++;
  }
  if (n) store.save();
  return n;
}

export function touchdownFor(store, policy) {
  const dest = policy.route?.destination;
  return dest ? detectTouchdown(store.data.tracks[policy.id] || [], dest) : null;
}
