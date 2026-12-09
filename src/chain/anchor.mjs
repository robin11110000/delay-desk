import { AccountAddress, DataBlob, SequenceNumber, TransactionExpiry } from '@concordium/web-sdk';
import { Transaction } from '@concordium/web-sdk/transactions';
import { grpc, explorerTx } from './client.mjs';
import { desk } from './desk.mjs';

/**
 * Anchoring = a `register_data` transaction whose payload is a 32-byte SHA-256 hash. It proves the data existed, unchanged,
 * at the block's timestamp without putting the data on chain.
 */
export function buildAnchorTx({ hashHex, sender, nonce, expiryMinutes = 5 }) {
  if (!/^[0-9a-f]{64}$/i.test(hashHex)) throw new Error('hashHex must be 32 bytes of hex');
  return Transaction.registerData({ data: new DataBlob(Buffer.from(hashHex, 'hex')) })
    .addMetadata({ sender: AccountAddress.fromBase58(sender), nonce: typeof nonce === 'bigint' || typeof nonce === 'number' ? SequenceNumber.create(nonce) : nonce, expiry: TransactionExpiry.futureMinutes(expiryMinutes) })
    .build();
}

export async function anchorHash(hashHex) {
  const d = desk();
  if (!d) throw new Error('desk wallet is not configured');
  const nonce = await grpc().getNextAccountNonce(d.account);
  const signed = await Transaction.signAndFinalize(buildAnchorTx({ hashHex, sender: d.address, nonce: nonce.nonce }), d.signer);
  const txHash = (await grpc().sendTransaction(signed)).toString();
  return { txHash, explorerUrl: explorerTx(txHash), hashHex };
}
