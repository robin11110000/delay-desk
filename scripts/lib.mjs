import { writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { AccountAddress, CcdAmount, ContractAddress, Energy, Parameter, ReceiveName, TransactionExpiry } from '@concordium/web-sdk';
import { Transaction } from '@concordium/web-sdk/transactions';
import { config } from '../src/config.mjs';
import { desk } from '../src/chain/desk.mjs';
import { grpc, explorerTx } from '../src/chain/client.mjs';

export const sha256 = (b) => createHash('sha256').update(b).digest('hex');

export async function mcp(name, args) {
  const r = await fetch(`${config.registryUrl}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: { network: config.network, ...args } } }) });
  const j = await r.json();
  if (j.error || j.result?.isError) throw new Error(`MCP ${name}: ${JSON.stringify(j.error ?? j.result.content)}`);
  return JSON.parse(j.result.content[0].text);
}

/** Submits a registry-built contract call (register / setAgentURI) from the desk account and waits for finalization. */
export async function sendRegistryCall(built) {
  const d = desk();
  const nonce = await grpc().getNextAccountNonce(d.account);
  const tx = Transaction.updateContract(
    { amount: CcdAmount.zero(), address: ContractAddress.create(BigInt(built.contract_address.index), BigInt(built.contract_address.subindex)), receiveName: ReceiveName.fromString(built.receive_name), message: Parameter.fromHexString(built.parameter_hex) },
    Energy.create(BigInt(built.suggested_energy)),
  ).addMetadata({ sender: d.account, nonce: nonce.nonce, expiry: TransactionExpiry.futureMinutes(10) }).build();
  const hash = await grpc().sendTransaction(await Transaction.signAndFinalize(tx, d.signer));
  const outcome = await grpc().waitForTransactionFinalization(hash, 120_000);
  const failed = outcome.summary?.type === 'accountTransaction' && outcome.summary.transactionType === 'failed';
  if (failed) throw new Error(`transaction ${hash} was rejected: ${JSON.stringify(outcome.summary.rejectReason)}`);
  return { hash: hash.toString(), url: explorerTx(hash.toString()) };
}

export const ROLES = {
  oracle: { name: 'Delay Desk Oracle', description: 'Resolves flight-delay policies from two independent ADS-B networks (OpenSky, adsb.lol) plus the FAA NAS feed. Requires the sources to agree, publishes a hashed evidence bundle for every verdict and anchors it on Concordium.', skills: [{ id: 'resolve-delay', name: 'Resolve flight delay', description: 'DELAYED / ON_TIME / CANCELLED / REVIEW / NO_DATA with an evidence hash.', tags: ['aviation', 'oracle'] }] },
  underwriter: { name: 'Delay Desk Underwriter', description: 'Quotes and sells parametric flight-delay cover over x402 (sponsored Concordium payments), gates buyers with a zero-knowledge age proof, and settles automatically on the oracle verdict.', skills: [{ id: 'quote-cover', name: 'Quote and sell delay cover', description: 'HTTP 402 payment flow; policy terms hashed and anchored.', tags: ['insurance', 'x402'] }] },
  forecaster: { name: 'Delay Desk FAA-aware Forecaster', description: 'Publishes probabilistic arrival-slip forecasts from live FAA conditions; scored by Brier score and rolled up per verified owner.', skills: [{ id: 'forecast-slip', name: 'Forecast arrival slip', description: 'P(arrival later than predicted by >= N minutes).', tags: ['forecasting'] }] },
};

export async function buildCard(role, tokenId) {
  const uri = `${config.baseUrl}/agents/${role}.json`;
  const r = await mcp('build_agent_card', { ...ROLES[role], agent_uri: uri, owner_account: desk().address, token_id: tokenId == null ? null : String(tokenId), provider: { organization: 'Delay Desk', url: config.baseUrl } });
  return { ...r, agent_uri: uri };
}
export function saveCard(role, json) { mkdirSync('web/public/agents', { recursive: true }); writeFileSync(`web/public/agents/${role}.json`, json); }
