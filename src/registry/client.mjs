import { getJson } from '../lib/http.mjs';
import { config } from '../config.mjs';

/** Thin client for the hosted Concordium Agent Registry REST service (no auth, rate limited). */
export async function checkBadge(idOrAccount, network) {
  return getJson(`${config.registryUrl}/v1/check-badge/${encodeURIComponent(idOrAccount)}${network ? '?network=' + network : ''}`, { ttlMs: 30_000 });
}
export async function verifyAgentCard(badge, network = config.network) {
  return getJson(`${config.registryUrl}/v1/verify-agent-card/${encodeURIComponent(badge)}?network=${network}`, { ttlMs: 30_000 });
}

/**
 * Counterparty gate: only deal with an agent whose badge resolves on chain, is Active and whose card hash
 * matches the on-chain metadata_hash. Returns { ok, ownerAccount, reasons }.
 */
export async function requireVerifiedAgent(badge, network = config.network) {
  if (!badge) return { ok: false, reasons: ['no badge supplied'] };
  try {
    const r = await checkBadge(badge, network);
    const c = r.checks || {};
    const reasons = [];
    if (!c.on_chain_agent_found) reasons.push('agent not found on chain');
    if (!c.status_active) reasons.push('agent is not Active');
    if (!c.hash_matches_on_chain) reasons.push('card hash does not match on-chain metadata_hash');
    if (!c.badge_present) reasons.push('card has no Concordium badge');
    return { ok: r.badge_valid === true && reasons.length === 0, ownerAccount: r.on_chain?.owner_account ?? null, tokenAddress: r.token_address, agentUri: r.agent_uri, cardSha256: r.card_sha256, reasons, network };
  } catch (e) {
    return { ok: false, reasons: [`registry lookup failed: ${e.message}`] };
  }
}
