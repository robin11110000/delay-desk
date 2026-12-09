import { readFileSync } from 'node:fs';
import { AccountAddress, DataBlob, SequenceNumber, TransactionExpiry, parseWallet, buildAccountSigner } from '@concordium/web-sdk';
import { Transaction } from '@concordium/web-sdk/transactions';
import { grpc } from './client.mjs';
import { config } from '../config.mjs';

/**
 * Anchoring = a `register_data` transaction whose payload is a 32-byte SHA-256 hash.
 * It proves the data existed (and was unchanged) at the block's timestamp without putting the data on chain.
 */
export function buildAnchorTx({ hashHex, sender, nonce, expiryMinutes = 5 }) {
  if (!/^[0-9a-f]{64}$/i.test(hashHex)) throw new Error('hashHex must be 32 bytes of hex');
  return Transaction.registerData({ data: new DataBlob(Buffer.from(hashHex, 'hex')) })
    .addMetadata({ sender: AccountAddress.fromBase58(sender), nonce: typeof nonce === 'bigint' || typeof nonce === 'number' ? SequenceNumber.create(nonce) : nonce, expiry: TransactionExpiry.futureMinutes(expiryMinutes) })
    .build();
}

/** Signs with a wallet export file and submits. Returns the transaction hash (hex). */
export async function anchorWithWallet(hashHex, walletFile = process.env.ANCHOR_WALLET_FILE) {
  if (!walletFile) throw new Error('ANCHOR_WALLET_FILE is not set: anchoring needs a signer (see README)');
  const wallet = parseWallet(readFileSync(walletFile, 'utf8'));
  const signer = buildAccountSigner(wallet);
  const sender = wallet.value.address;
  const nonce = await grpc().getNextAccountNonce(AccountAddress.fromBase58(sender));
  const unsigned = buildAnchorTx({ hashHex, sender, nonce: nonce.nonce ?? nonce });
  const finalized = await Transaction.signAndFinalize(unsigned, signer);
  const txHash = await grpc().sendTransaction(finalized);
  return { txHash: txHash.toString(), explorerUrl: `${config.explorer}/transaction/${txHash.toString()}` };
}
