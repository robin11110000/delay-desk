import { getJson } from '../lib/http.mjs';

/**
 * Optional second, independent source: scheduled + actual/revised times from AeroDataBox (RapidAPI).
 * Requires AERODATABOX_KEY. Returns null when no key is configured.
 */
export async function scheduleFor(flightIata, dateLocal, key = process.env.AERODATABOX_KEY) {
  if (!key) return null;
  const url = `https://aerodatabox.p.rapidapi.com/flights/number/${encodeURIComponent(flightIata)}/${dateLocal}`;
  const arr = await getJson(url, { ttlMs: 60_000, headers: { 'x-rapidapi-key': key, 'x-rapidapi-host': 'aerodatabox.p.rapidapi.com' } });
  const f = Array.isArray(arr) ? arr[0] : null;
  if (!f) return null;
  const t = (x) => (x?.utc ? Date.parse(x.utc.replace(' ', 'T').replace(/Z?$/, 'Z')) : null);
  return {
    source: 'aerodatabox',
    status: f.status,
    scheduledArrivalMs: t(f.arrival?.scheduledTime),
    actualArrivalMs: t(f.arrival?.runwayTime) ?? t(f.arrival?.revisedTime),
    scheduledDepartureMs: t(f.departure?.scheduledTime),
    actualDepartureMs: t(f.departure?.runwayTime) ?? t(f.departure?.revisedTime),
    origin: f.departure?.airport?.iata, destination: f.arrival?.airport?.iata,
  };
}
