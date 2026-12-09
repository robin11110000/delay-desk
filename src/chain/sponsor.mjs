import { AccountAddress, CcdAmount, DataBlob, TransactionExpiry } from '@concordium/web-sdk';
import { Transaction } from '@concordium/web-sdk/transactions';
import { TokenId, TokenOperationType, TokenAmount, CborMemo, Cbor, CborAccountAddress } from '@concordium/web-sdk/plt';
import { grpc } from './client.mjs';
import { desk } from './desk.mjs';
import { config } from '../config.mjs';

export const bigintSafe = (_, v) => (typeof v === 'bigint' ? (v <= BigInt(Number.MAX_SAFE_INTEGER) && v >= BigInt(Number.MIN_SAFE_INTEGER) ? Number(v) : v.toString()) : v);

/**
 * Builds the premium payment as a SPONSORED transaction, following Concordium's sponsor-service tutorial: the desk
 * (sponsor) signs and pays the CCD fee, the traveller's wallet signs the transfer. The traveller needs no spare CCD
 * for fees. The memo carries the quote's intent hash, binding the payment to exactly this purchase.
 * Returns JSON for Transaction.signableFromJSON in the browser.
 */
export async function sponsoredPremium({ sender, amount, intentHashHex }) {
  const d = desk();
  if (!d) throw new Error('desk wallet is not configured');
  const senderAddress = AccountAddress.fromBase58(sender);
  const nonce = await grpc().getNextAccountNonce(senderAddress);
  const meta = { sender: senderAddress, nonce: nonce.nonce, expiry: TransactionExpiry.futureMinutes(5) };
  const memo = new DataBlob(Buffer.from(intentHashHex, 'hex'));
  let builder;
  if (config.asset.kind === 'CCD') {
    builder = Transaction.transfer({ toAddress: d.account, amount: CcdAmount.fromMicroCcd(BigInt(Math.round(Number(amount) * 1e6))) }, memo);
  } else {
    const ops = [{ [TokenOperationType.Transfer]: { amount: TokenAmount.fromDecimal(amount, config.asset.decimals), recipient: CborAccountAddress.fromAccountAddress(d.account), memo: CborMemo.fromString(intentHashHex) } }];
    builder = Transaction.tokenUpdate({ tokenId: TokenId.fromString(config.asset.tokenId), operations: Cbor.encode(ops) });
  }
  const sponsorable = builder.addMetadata(meta).addSponsor(d.account).build();
  const sponsored = await Transaction.sponsor(sponsorable, d.signer);
  return JSON.parse(JSON.stringify(Transaction.toJSON(sponsored), bigintSafe));
}
