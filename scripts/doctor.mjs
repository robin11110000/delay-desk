// `npm run doctor`: checks everything a judge-ready deployment needs, and says exactly what is missing.
import { config, assetLabel } from '../src/config.mjs';
import { desk } from '../src/chain/desk.mjs';
import { accountBalances } from '../src/chain/payments.mjs';
import { grpc } from '../src/chain/client.mjs';
import { checkBadge } from '../src/registry/client.mjs';
import { Store } from '../src/store.mjs';

const rows = [];
const check = async (label, fn) => { try { const r = await fn(); rows.push([r === false ? 'FAIL' : 'ok', label, typeof r === 'string' ? r : '']); } catch (e) { rows.push(['FAIL', label, e.message]); } };

await check('node reachable', async () => { const i = await grpc().getConsensusStatus(); return `${config.grpcHost} (last finalized height ${i.lastFinalizedBlockHeight})`; });
await check('desk wallet loaded', async () => { if (!desk()) throw new Error('set DESK_WALLET_JSON or DESK_WALLET_FILE (a Concordium wallet export of a testnet account)'); return desk().address; });
await check('desk funded (CCD)', async () => { const b = await accountBalances(desk().address); if (b.ccd < 100) throw new Error(`only ${b.ccd} CCD: use the wallet faucet (Activity -> Request CCD)`); return `${b.ccd.toFixed(2)} CCD`; });
if (config.asset.kind === 'PLT') await check(`PLT ${config.asset.tokenId} exists`, async () => { const { TokenId } = await import('@concordium/web-sdk/plt'); const i = await grpc().getTokenInfo(TokenId.fromString(config.asset.tokenId)); return `decimals ${i.state.decimals}`; });
await check('SESSION_SECRET (>= 32 chars)', async () => { if (config.sessionSecret.length < 32) throw new Error('generate one: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"'); });
await check('CRON_SECRET set', async () => { if (!config.cronSecret) throw new Error('set CRON_SECRET and the same value as a GitHub Actions secret'); });
await check('durable storage', async () => { const s = await Store.load(); if (!s.durable) throw new Error('no Redis configured (UPSTASH_REDIS_REST_URL / KV_REST_API_URL)'); return s.mode; });
await check('registry reachable', async () => { const r = await fetch(`${config.registryUrl}/healthz`); if (!r.ok) throw new Error(`HTTP ${r.status}`); return (await r.json()).version; });
await check('agents registered and verified', async () => {
  const r = await checkBadge(desk().address, config.network);
  if (!r.agent_count) throw new Error('none yet: run `npm run register-agents`');
  const bad = r.agents.filter((a) => !a.badge_valid);
  if (bad.length) throw new Error(`${bad.length}/${r.agent_count} not valid yet: ${bad.map((a) => a.issues?.[0]?.message).join('; ')}`);
  return `${r.agent_count} agents, all badges valid`;
});

for (const [s, l, d] of rows) console.log(`${s === 'ok' ? '  ok ' : ' FAIL'}  ${l}${d ? '  ' + d : ''}`);
console.log(`\nnetwork ${config.network}, asset ${assetLabel()}, base url ${config.baseUrl}`);
process.exit(rows.some((r) => r[0] === 'FAIL') ? 1 : 0);
