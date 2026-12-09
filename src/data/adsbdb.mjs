import { getJson } from '../lib/http.mjs';

/** Route (origin/destination airports with coordinates) for a callsign. adsbdb.com, free, no key. */
export async function routeFor(callsign) {
  try {
    const d = await getJson(`https://api.adsbdb.com/v0/callsign/${encodeURIComponent(callsign)}`, { ttlMs: 6 * 3600_000 });
    const r = d?.response?.flightroute;
    if (!r) return null;
    const ap = (a) => a && { iata: a.iata_code, icao: a.icao_code, name: a.name, city: a.municipality, lat: a.latitude, lon: a.longitude };
    return { source: 'adsbdb', callsign: r.callsign, airline: r.airline?.name, origin: ap(r.origin), destination: ap(r.destination) };
  } catch (e) {
    if (e.status === 404) return null;
    throw e;
  }
}
