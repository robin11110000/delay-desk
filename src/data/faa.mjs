import { getText } from '../lib/http.mjs';

const FAA_URL = 'https://nasstatus.faa.gov/api/airport-status-information';

const tag = (s, t) => (s.match(new RegExp(String.raw`<${t}[^>]*>([\s\S]*?)</${t}>`)) || [])[1]?.trim();
// NOTAM closures are often partial (general aviation only, one runway, ...). Only a closure with no
// such qualifier is treated as the whole airport being shut to airline traffic.
const PARTIAL = /NON SKED|TRANSIENT|GA|GA ACFT|EXC|EXCEPT|OTHER THAN|RWY|TWY|APRON|PPR|CIVIL|MIL/i;
export const isPartialClosure = (reason) => PARTIAL.test(reason || '');
const minutes = (s) => (s ? Number((s.match(/(\d+)\s*minute/i) || s.match(/(\d+)/) || [])[1]) || null : null);

/**
 * Parses the FAA NAS status feed into per-airport conditions.
 * Verified structures: general arrival/departure delays and airport closures.
 * Ground delay / ground stop blocks are parsed generically (any block with <ARPT>)
 * because they did not appear in the sample we captured; treat those as best-effort.
 */
export function parseFaa(xml) {
  const updated = tag(xml, 'Update_Time') || null;
  const airports = {};
  const add = (code, entry) => {
    if (!code) return;
    (airports[code] ||= []).push(entry);
  };
  const groups = xml.match(/<Delay_type>[\s\S]*?<\/Delay_type>/g) || [];
  for (const g of groups) {
    const kind = tag(g, 'Name') || 'Unknown';
    // closures
    for (const b of g.match(/<Airport>[\s\S]*?<\/Airport>/g) || []) {
      const reason = tag(b, 'Reason') || '';
      add(tag(b, 'ARPT'), { kind: 'closure', partial: isPartialClosure(reason), reason, start: tag(b, 'Start'), reopen: tag(b, 'Reopen') });
    }
    // general delays
    for (const b of g.match(/<Delay>[\s\S]*?<\/Delay>/g) || []) {
      const ad = b.match(/<Arrival_Departure Type="([^"]+)">([\s\S]*?)<\/Arrival_Departure>/);
      add(tag(b, 'ARPT'), {
        kind: 'delay', direction: ad?.[1] || null, reason: tag(b, 'Reason'),
        minMinutes: minutes(tag(ad?.[2] || '', 'Min')), maxMinutes: minutes(tag(ad?.[2] || '', 'Max')),
        avgMinutes: minutes(tag(b, 'Avg')), trend: tag(ad?.[2] || '', 'Trend') || tag(b, 'Trend') || null,
      });
    }
    // ground delay / ground stop programs (best effort, tag names vary)
    if (/ground/i.test(kind)) {
      for (const b of g.match(/<(Ground_Delay|Program|Ground_Stop)>[\s\S]*?<\/\1>/g) || []) {
        add(tag(b, 'ARPT'), { kind: /stop/i.test(kind) ? 'ground_stop' : 'ground_delay', reason: tag(b, 'Reason'), avgMinutes: minutes(tag(b, 'Avg')), maxMinutes: minutes(tag(b, 'Max')), endTime: tag(b, 'End_Time') || null });
      }
    }
  }
  return { updated, airports };
}

export async function fetchFaa() {
  const xml = await getText(FAA_URL, { ttlMs: 60_000 });
  return { source: 'faa-nas-status', fetchedAt: new Date().toISOString(), ...parseFaa(xml) };
}

/** Worst current delay (in minutes) the FAA reports for an airport code, or 0. Closures = Infinity. */
export function faaSeverity(faa, code) {
  const list = faa?.airports?.[code] || [];
  let worst = 0;
  for (const e of list) {
    if (e.kind === 'closure' && e.partial) continue; // does not stop scheduled airline service
    if (e.kind === 'closure' || e.kind === 'ground_stop') return Infinity;
    worst = Math.max(worst, e.maxMinutes || e.avgMinutes || e.minMinutes || 0);
  }
  return worst;
}
