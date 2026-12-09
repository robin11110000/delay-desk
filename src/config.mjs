import { existsSync, readFileSync } from 'node:fs';

/** Minimal .env loader (no dependency). Real environment variables win over the file. */
export function loadEnv(file = '.env') {
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
loadEnv();

const e = process.env;
const network = e.CCD_NETWORK || 'testnet';
export const GENESIS = {
  testnet: '4221332d34e1694168c2a0c0b3fd0f273809612cb13d000d5c2e00e85f50f796',
  mainnet: '9dd9ca4d19e9393877d2c44b70f89acbfc0883c2243e5eeaecc0d1cd0503f478',
};

export const config = {
  network,
  genesisHash: GENESIS[network],
  grpcHost: e.CCD_GRPC_HOST || (network === 'mainnet' ? 'grpc.mainnet.concordium.software' : 'grpc.testnet.concordium.com'),
  grpcPort: Number(e.CCD_GRPC_PORT || 20000),
  explorer: network === 'mainnet' ? 'https://ccdscan.io' : 'https://testnet.ccdscan.io',

  // The desk wallet: contents of a Concordium wallet export (.export JSON). Signs payouts, anchors and sponsorship.
  deskWalletJson: e.DESK_WALLET_JSON || '',
  deskWalletFile: e.DESK_WALLET_FILE || '',

  // Payment asset. CCD works for every funded testnet wallet. A PLT only works if holders are allowed (many testnet PLTs
  // have allow lists, e.g. EUDemo), so PLT is opt-in: set PAYMENT_ASSET=PLT and PLT_TOKEN_ID.
  asset: { kind: (e.PAYMENT_ASSET || 'CCD').toUpperCase() === 'PLT' ? 'PLT' : 'CCD', tokenId: e.PLT_TOKEN_ID || '', decimals: Number(e.PLT_DECIMALS || 6) },
  payout: Number(e.PAYOUT_AMOUNT || 20),
  loading: Number(e.PREMIUM_LOADING || 1.15),

  // Risk limits: the desk pays claims from its own balance, so open exposure is capped against it.
  risk: {
    maxExposureRatio: Number(e.MAX_EXPOSURE_RATIO || 0.6),   // open payouts may not exceed this share of the desk balance
    maxPerAirport: Number(e.MAX_OPEN_PER_AIRPORT || 4),      // correlated risk: one storm delays many flights into one hub
    maxPerWallet: Number(e.MAX_OPEN_PER_WALLET || 3),        // adverse selection: limit how much one buyer can pile on
    minEtaMin: Number(e.MIN_ETA_MIN || 12),                  // purchase cutoff before the predicted landing
    reserveFloorCcd: Number(e.RESERVE_FLOOR_CCD || 50),      // never quote if the desk would fall below this after all open payouts
  },
  sessionSecret: e.SESSION_SECRET || '',
  cronSecret: e.CRON_SECRET || '',
  requireGate: e.REQUIRE_ZK_GATE !== '0',
  minAge: Number(e.REQUIRED_AGE || 18),
  requireEU: e.REQUIRE_EU_RESIDENCY === '1',
  idpIndexes: (e.TRUSTED_IDP_INDEXES || '0,1,2,3').split(',').map(Number),

  redis: { url: e.UPSTASH_REDIS_REST_URL || e.KV_REST_API_URL || '', token: e.UPSTASH_REDIS_REST_TOKEN || e.KV_REST_API_TOKEN || '' },

  registryUrl: (e.REGISTRY_MCP_URL || 'https://agent-registry-mcp.concordium.com').replace(/\/$/, ''),
  badges: { oracle: e.BADGE_ORACLE || '', underwriter: e.BADGE_UNDERWRITER || '', forecaster: e.BADGE_FORECASTER || '' },
  aerodataboxKey: e.AERODATABOX_KEY || '',
  baseUrl: e.BASE_URL || (e.VERCEL_PROJECT_PRODUCTION_URL ? `https://${e.VERCEL_PROJECT_PRODUCTION_URL}` : 'http://localhost:8787'),
  port: Number(e.PORT || 8787),
};
export const assetLabel = () => (config.asset.kind === 'CCD' ? 'CCD' : config.asset.tokenId);
