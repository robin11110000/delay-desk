// Writes agents/*.json (ERC-8004 registration + A2A card, with the Concordium badge extension once known) and prints the
// SHA-256 of each card, which is the metadata_hash to register on chain. Re-run after setting BADGE_* and BASE_URL.
import { writeFileSync, mkdirSync } from 'node:fs';
import { sha256Hex } from '../src/lib/hash.mjs';
import { config } from '../src/config.mjs';
const BASE = process.env.BASE_URL || 'http://localhost:8787';
const EXT = 'https://docs.concordium.com/a2a-extensions/concordium-badge/v1';
const roles = {
  oracle: ['Delay Desk Oracle', 'Reads ADS-B (OpenSky) and the FAA NAS feed, requires two independent sources to agree, and publishes hashed evidence bundles with each verdict.', [{ id: 'resolve-delay', name: 'Resolve flight delay', description: 'Returns DELAYED/ON_TIME/CANCELLED/REVIEW/NO_DATA with an evidence hash.' }]],
  underwriter: ['Delay Desk Underwriter', 'Quotes and sells parametric delay cover over x402 in a PLT stablecoin and settles on the oracle verdict.', [{ id: 'quote-cover', name: 'Quote and sell delay cover', description: 'HTTP 402 payment flow; policy terms are hashed.' }]],
  forecaster: ['Delay Desk FAA-aware Forecaster', 'Publishes probabilistic delay forecasts, scored by Brier score and rolled up per verified owner.', [{ id: 'forecast-delay', name: 'Forecast delay probability', description: 'P(delay >= threshold) for a flight.' }]],
};
mkdirSync('agents', { recursive: true });
for (const [role, [name, description, skills]] of Object.entries(roles)) {
  const badge = config.badges[role];
  const card = { type: 'https://eips.ethereum.org/EIPS/eip-8004#registration-v1', name, description, version: '0.1.0', url: `${BASE}/agents/${role}.json`, skills,
    capabilities: { extensions: badge ? [{ uri: EXT, params: { tokenAddress: badge, network: config.network } }] : [] },
    supportedInterfaces: [{ url: `${BASE}/api`, protocolBinding: 'HTTP+JSON', protocolVersion: '1.0' }] };
  writeFileSync(`agents/${role}.json`, JSON.stringify(card, null, 2));
  console.log(role.padEnd(12), 'sha256', sha256Hex(readBytes(`agents/${role}.json`)), badge ? '(badge embedded)' : '(no badge yet)');
}
import { readFileSync } from 'node:fs';
function readBytes(f) { return readFileSync(f); }
