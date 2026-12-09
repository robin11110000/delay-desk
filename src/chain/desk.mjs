import { readFileSync } from 'node:fs';
import { AccountAddress, parseWallet, buildAccountSigner } from '@concordium/web-sdk';
import { config } from '../config.mjs';

let cached;
/** The desk wallet signs payouts, refunds, anchors and sponsorship. It is loaded from env / file, never logged. */
export function desk() {
  if (cached !== undefined) return cached;
  let raw = config.deskWalletJson;
  if (!raw && config.deskWalletFile) raw = readFileSync(config.deskWalletFile, 'utf8');
  if (!raw) return (cached = null);
  const wallet = parseWallet(raw);
  cached = { address: wallet.value.address, account: AccountAddress.fromBase58(wallet.value.address), signer: buildAccountSigner(wallet) };
  return cached;
}
export const deskAddress = () => desk()?.address ?? null;
