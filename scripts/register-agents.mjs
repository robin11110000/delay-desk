// Registers the three Delay Desk agents in the Concordium Agent Registry (CIS-8004) from the desk account, then pins
// each agent card (with its Verified by Concordium badge) on chain. Uses the hosted registry's own builders; keys stay here.
//   1. mint each agent NFT (register)           2. read back token ids   3. build the final card with the badge
//   4. write web/public/agents/<role>.json      5. setAgentURI with the card's SHA-256
// After this: commit + deploy so the cards are served at BASE_URL/agents/<role>.json, then run `npm run doctor`.
import { desk } from '../src/chain/desk.mjs';
import { checkBadge } from '../src/registry/client.mjs';
import { config } from '../src/config.mjs';
import { ROLES, buildCard, mcp, saveCard, sendRegistryCall, sha256 } from './lib.mjs';

if (!desk()) { console.error('Set DESK_WALLET_JSON or DESK_WALLET_FILE first.'); process.exit(1); }
if (/localhost/.test(config.baseUrl)) { console.error(`BASE_URL is ${config.baseUrl}. Set it to the public https URL of your deployment: the card URL is written on chain.`); process.exit(1); }
const owner = desk().address;
const have = await checkBadge(owner, config.network).catch(() => ({ agents: [] }));
const roles = Object.keys(ROLES);
console.log(`owner ${owner}; ${have.agents?.length ?? 0} agents already registered`);

// 1. mint (only as many as are missing)
const toMint = roles.slice(have.agents?.length ?? 0);
for (const role of toMint) {
  const card = await buildCard(role, null);
  const built = await mcp('build_register', { sender: owner, agent_uri: card.agent_uri, metadata_hash_hex: card.metadata_hash_hex });
  const tx = await sendRegistryCall(built);
  console.log(`registered ${role}: ${tx.url}`);
}

// 2. read back token ids, in mint order
const after = await checkBadge(owner, config.network);
const agents = [...after.agents].sort((a, b) => a.token_id - b.token_id);
if (agents.length < roles.length) { console.error(`expected ${roles.length} agents, registry shows ${agents.length}. Wait a few seconds and re-run.`); process.exit(1); }

// 3-5. final card with badge, then pin its hash
for (const [i, role] of roles.entries()) {
  const a = agents[i];
  const card = await buildCard(role, a.token_id);
  saveCard(role, card.agent_card_json);
  const hash = sha256(Buffer.from(card.agent_card_json));
  if (hash !== card.metadata_hash_hex) console.warn(`  note: local hash ${hash} differs from builder hash ${card.metadata_hash_hex}; using the hash of the exact bytes written`);
  const built = await mcp('build_set_agent_uri', { sender: owner, token_id: String(a.token_id), agent_uri: card.agent_uri, metadata_hash_hex: hash });
  const tx = await sendRegistryCall(built);
  console.log(`${role}: token ${a.token_address} card hash ${hash.slice(0, 12)}… pinned ${tx.url}`);
}
console.log(`\nDone. Now commit web/public/agents/*.json, redeploy, and set BADGE_ORACLE / BADGE_UNDERWRITER / BADGE_FORECASTER (optional), then:  npm run doctor`);
