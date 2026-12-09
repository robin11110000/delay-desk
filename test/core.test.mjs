import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canonicalize, hashObject } from '../src/lib/hash.mjs';
import { parseFlight } from '../src/lib/airlines.mjs';
import { computeVerdict } from '../src/oracle/verdict.mjs';
import { detectTouchdown } from '../src/oracle/touchdown.mjs';
import { runForecast } from '../src/forecaster/forecaster.mjs';
import { brier, leaderboard } from '../src/forecaster/scoring.mjs';
import { parseFaa, faaSeverity } from '../src/data/faa.mjs';
import { Store } from '../src/store.mjs';
import { etaMinutes } from '../src/oracle/oracle.mjs';
import { AuditLog } from '../src/audit.mjs';

const MIN = 60_000;
const base = Date.parse('2026-12-10T20:00:00Z'); // predicted ARRIVAL recorded at purchase
const terms = (over = {}) => ({ baselineArrivalMs: base, thresholdMin: 20, resolution: { taxiAllowanceMin: 8, toleranceMin: 10, minSources: 2, requireFaaCorroboration: true, noDataRefundAfterHours: 24, reviewRefundAfterHours: 6, ...over } });
const td = (source, minAfterBase) => ({ source, touchdownMs: base + minAfterBase * MIN - 8 * MIN });

test('canonical hashing is key-order independent', () => {
  assert.equal(canonicalize({ b: 1, a: [2, { d: 1, c: 2 }] }), canonicalize({ a: [2, { c: 2, d: 1 }], b: 1 }));
  assert.equal(hashObject({ x: 1, y: 2 }), hashObject({ y: 2, x: 1 }));
  assert.notEqual(hashObject({ x: 1 }), hashObject({ x: 2 }));
});

test('flight number parsing maps IATA and ICAO forms', () => {
  assert.equal(parseFlight('UA 1234').callsign, 'UAL1234');
  assert.equal(parseFlight('ual1234').flight, 'UA1234');
  assert.equal(parseFlight('IGO601V'), null);
});

test('verdict: two agreeing sources past the threshold -> DELAYED', () => {
  const v = computeVerdict({ terms: terms(), obs: { sources: [td('opensky', 27), td('adsb-lol', 31)] }, nowMs: base + 2 * 3600e3 });
  assert.equal(v.state, 'DELAYED');
  assert.ok(v.delayMinutes >= 20);
});

test('verdict: sources that disagree go to REVIEW, never silently resolved', () => {
  const v = computeVerdict({ terms: terms(), obs: { sources: [td('opensky', 2), td('adsb-lol', 40)] }, nowMs: base + 3600e3 });
  assert.equal(v.state, 'REVIEW');
});

test('verdict: an unresolved REVIEW refunds after the review window instead of hanging forever', () => {
  const v = computeVerdict({ terms: terms(), obs: { sources: [td('opensky', 2), td('adsb-lol', 40)] }, nowMs: base + 7 * 3600e3 });
  assert.equal(v.state, 'NO_DATA');
});

test('verdict: below threshold -> ON_TIME', () => {
  const v = computeVerdict({ terms: terms(), obs: { sources: [td('opensky', -3), td('adsb-lol', 1)] }, nowMs: base + 3600e3 });
  assert.equal(v.state, 'ON_TIME');
});

test('verdict: one source is REVIEW; a lone delay needs FAA corroboration when only one source is required', () => {
  const one = { sources: [td('opensky', 40)] };
  assert.equal(computeVerdict({ terms: terms(), obs: one, nowMs: base + 3600e3 }).state, 'REVIEW');
  assert.equal(computeVerdict({ terms: terms({ minSources: 1 }), obs: one, nowMs: base + 3600e3 }).state, 'REVIEW');
  assert.equal(computeVerdict({ terms: terms({ minSources: 1 }), obs: { ...one, faaDestSeverityMin: 45 }, nowMs: base + 3600e3 }).state, 'DELAYED');
});

test('verdict: no data -> PENDING, then NO_DATA (refund) after the window; cancellation recognised', () => {
  assert.equal(computeVerdict({ terms: terms(), obs: { sources: [] }, nowMs: base + 3600e3 }).state, 'PENDING');
  assert.equal(computeVerdict({ terms: terms(), obs: { sources: [] }, nowMs: base + 25 * 3600e3 }).state, 'NO_DATA');
  assert.equal(computeVerdict({ terms: terms(), obs: { sources: [], status: 'Canceled' }, nowMs: base }).state, 'CANCELLED');
});

test('touchdown detection: transition near destination, coverage-loss inference, and rejection of unrelated tracks', () => {
  const dest = { lat: 41.9786, lon: -87.9048 };
  const t = detectTouchdown([{ t: 0, lat: 41.9, lon: -87.7, onGround: false, altM: 600 }, { t: 30_000, lat: 41.98, lon: -87.9, onGround: true, altM: 0 }], dest);
  assert.equal(t.touchdownMs, 15_000); assert.equal(t.uncertaintyMs, 15_000); assert.equal(t.inferred, false);
  assert.equal(detectTouchdown([{ t: 0, lat: 10, lon: 10, onGround: false }, { t: 5, lat: 10, lon: 10, onGround: true }], dest), null);
  assert.equal(detectTouchdown([{ t: 0, lat: 41.98, lon: -87.9, onGround: true }], dest), null);
  const lost = [{ t: 0, lat: 41.99, lon: -87.95, onGround: false, altM: 200 }];
  assert.equal(detectTouchdown(lost, dest, { nowMs: 60_000 }), null);               // too soon to call it
  const inferred = detectTouchdown(lost, dest, { nowMs: 10 * 60_000 });             // silent for 10 min, low and near
  assert.equal(inferred.inferred, true);
  assert.equal(detectTouchdown([{ t: 0, lat: 41.99, lon: -87.95, onGround: false, altM: 9000 }], dest, { nowMs: 10 * 60_000 }), null); // high altitude: not landed
});

test('forecasters: FAA-aware raises probability under delays, closure is near-certain, longer slips are rarer', () => {
  const calm = runForecast('faa-aware-v0', { thresholdMin: 20, originDelayMin: 0, destDelayMin: 0 }).probability;
  const bad = runForecast('faa-aware-v0', { thresholdMin: 20, originDelayMin: 45, destDelayMin: 60 }).probability;
  assert.ok(bad > calm);
  assert.ok(runForecast('faa-aware-v0', { thresholdMin: 20, destClosed: true }).probability > 0.9);
  assert.ok(runForecast('baseline-const-v0', { thresholdMin: 5 }).probability > runForecast('baseline-const-v0', { thresholdMin: 30 }).probability);
});

test('brier scoring and per-owner roll-up includes every agent an owner runs', () => {
  assert.equal(brier(1, true), 0);
  assert.equal(brier(0.5, false), 0.25);
  const lb = leaderboard([
    { forecasterId: 'a1', ownerRef: 'ownerA', probability: 0.9, outcome: true },
    { forecasterId: 'a2', ownerRef: 'ownerA', probability: 0.9, outcome: false }, // the "abandoned bot" still counts
    { forecasterId: 'b1', ownerRef: 'ownerB', probability: 0.5, outcome: true },
  ]);
  const a = lb.find((x) => x.ownerRef === 'ownerA');
  assert.equal(a.agents.length, 2);
  assert.equal(a.settled, 2);
  assert.equal(a.meanBrier, 0.41); // (0.01 + 0.81) / 2
});

test('FAA parser reads delays and closures and computes severity', () => {
  const xml = `<AIRPORT_STATUS_INFORMATION><Update_Time>t</Update_Time>
  <Delay_type><Name>General Arrival/Departure Delay Info</Name><Arrival_Departure_Delay_List>
   <Delay><ARPT>LAS</ARPT><Reason>RWY:Maintenance</Reason><Arrival_Departure Type="Departure"><Min>16 minutes</Min><Max>30 minutes</Max><Trend>Increasing</Trend></Arrival_Departure></Delay>
  </Arrival_Departure_Delay_List></Delay_type>
  <Delay_type><Name>Airport Closures</Name><Airport_Closure_List><Airport><ARPT>SNA</ARPT><Reason>closed</Reason><Start>a</Start><Reopen>b</Reopen></Airport></Airport_Closure_List></Delay_type>
  </AIRPORT_STATUS_INFORMATION>`;
  const f = parseFaa(xml);
  assert.equal(f.airports.LAS[0].maxMinutes, 30);
  assert.equal(faaSeverity(f, 'LAS'), 30);
  assert.equal(faaSeverity(f, 'SNA'), Infinity);
  assert.equal(faaSeverity(f, 'JFK'), 0);
});

test('audit log is hash-chained: tampering is detected', () => {
  const store = new Store();
  const log = new AuditLog(store);
  log.append({ actor: 'oracle', action: 'verdict', ref: 'p1', detail: { state: 'DELAYED' } });
  log.append({ actor: 'underwriter', action: 'payout', ref: 'p1' });
  assert.equal(log.verify().ok, true);
  store.data.audit[0].detail.state = 'ON_TIME';
  assert.equal(log.verify().ok, false);
  assert.equal(log.verify().brokenAt, 1);
});

test('FAA: a general-aviation-only closure (real LAS NOTAM text) is not treated as a full closure', () => {
  const xml = `<AIRPORT_STATUS_INFORMATION><Update_Time>t</Update_Time><Delay_type><Name>Airport Closures</Name><Airport_Closure_List>
   <Airport><ARPT>LAS</ARPT><Reason>!LAS 10/160 LAS AD AP CLSD TO NON SKED TRANSIENT GA ACFT EXC 24HR PPR 702-261-7775</Reason><Start>a</Start><Reopen>b</Reopen></Airport>
   <Airport><ARPT>SNA</ARPT><Reason>!SNA 12/024 SNA AD AP CLSD DLY 0730-1415 2612080730-2612121415</Reason><Start>a</Start><Reopen>b</Reopen></Airport>
  </Airport_Closure_List></Delay_type></AIRPORT_STATUS_INFORMATION>`;
  const f = parseFaa(xml);
  assert.equal(f.airports.LAS[0].partial, true);
  assert.equal(faaSeverity(f, 'LAS'), 0);
  assert.equal(faaSeverity(f, 'SNA'), Infinity); // unqualified closure still counts
});
