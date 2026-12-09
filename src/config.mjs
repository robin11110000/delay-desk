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
export const config = {
  port: Number(e.PORT || 8787),
  network: e.CCD_NETWORK || 'testnet',
  grpcHost: e.CCD_GRPC_HOST || 'grpc.testnet.concordium.com',
  grpcPort: Number(e.CCD_GRPC_PORT || 20000),
  accounts: { underwriter: e.UNDERWRITER_ACCOUNT || '', oracle: e.ORACLE_ACCOUNT || '', sponsor: e.SPONSOR_ACCOUNT || '' },
  plt: { tokenId: e.PLT_TOKEN_ID || 'EUDemo', decimals: Number(e.PLT_DECIMALS || 6) },
  registryUrl: (e.REGISTRY_MCP_URL || 'https://agent-registry-mcp.concordium.com').replace(/\/$/, ''),
  badges: { oracle: e.BADGE_ORACLE || '', underwriter: e.BADGE_UNDERWRITER || '', forecaster: e.BADGE_FORECASTER || '' },
  simulatePayments: e.SIMULATE_PAYMENTS === '1',
  explorer: 'https://testnet.ccdscan.io',
};
