// IATA airline code -> ICAO callsign prefix (the prefix ADS-B transponders broadcast).
export const IATA_TO_ICAO = {
  UA: 'UAL', AA: 'AAL', DL: 'DAL', WN: 'SWA', B6: 'JBU', AS: 'ASA', NK: 'NKS',
  F9: 'FFT', G4: 'AAY', HA: 'HAL', SY: 'SCX', MX: 'MXY', YX: 'RPA', OO: 'SKW',
  BA: 'BAW', LH: 'DLH', AF: 'AFR', KL: 'KLM', EK: 'UAE', QR: 'QTR', AC: 'ACA',
};
const ICAO_TO_IATA = Object.fromEntries(Object.entries(IATA_TO_ICAO).map(([a, b]) => [b, a]));

/**
 * Accepts "UA1234", "UA 1234", "UAL1234". Returns null if it cannot be mapped.
 * Note: ADS-B callsigns are not always the commercial flight number (e.g. some
 * carriers use alphanumeric callsigns); unmappable input returns null.
 */
export function parseFlight(input) {
  const s = String(input || '').toUpperCase().replace(/[\s-]/g, '');
  let m = s.match(/^([A-Z]{3})(\d{1,4}[A-Z]?)$/);
  if (m && ICAO_TO_IATA[m[1]]) return { iata: ICAO_TO_IATA[m[1]], icao: m[1], number: m[2], callsign: s, flight: ICAO_TO_IATA[m[1]] + m[2] };
  m = s.match(/^([A-Z0-9]{2})(\d{1,4}[A-Z]?)$/);
  if (m && IATA_TO_ICAO[m[1]]) return { iata: m[1], icao: IATA_TO_ICAO[m[1]], number: m[2], callsign: IATA_TO_ICAO[m[1]] + m[2], flight: s };
  return null;
}
