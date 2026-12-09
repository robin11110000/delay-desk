import { CcdAmount, DataBlob, AccountAddress, TransactionExpiry } from '@concordium/web-sdk';
import { Transaction } from '@concordium/web-sdk/transactions';
import { TokenId, TokenOperationType, TokenAmount, CborMemo, Cbor, CborAccountAddress } from '@concordium/web-sdk/plt';
import { grpc, explorerTx } from './client.mjs';
import { desk } from './desk.mjs';
import { config } from '../config.mjs';

/** Desk pays `amount` to `to` (payout or refund) and returns the tx hash. Memo = policy reference. */
export async function payFromDesk({ to, amount, memoText }) {
  const d = desk();
  if (!d) throw new Error('desk wallet is not configured');
  const nonce = await grpc().getNextAccountNonce(d.account);
  const meta = { sender: d.account, nonce: nonce.nonce, expiry: TransactionExpiry.futureMinutes(5) };
  let builder;
  if (config.asset.kind === 'CCD') {
    builder = Transaction.transfer({ toAddress: AccountAddress.fromBase58(to), amount: CcdAmount.fromMicroCcd(BigInt(Math.round(Number(amount) * 1e6))) }, new DataBlob(Buffer.from(memoText, 'utf8').subarray(0, 200)));
  } else {
    const ops = [{ [TokenOperationType.Transfer]: { amount: TokenAmount.fromDecimal(amount, config.asset.decimals), recipient: CborAccountAddress.fromAccountAddress(AccountAddress.fromBase58(to)), memo: CborMemo.fromString(memoText.slice(0, 200)) } }];
    builder = Transaction.tokenUpdate({ tokenId: TokenId.fromString(config.asset.tokenId), operations: Cbor.encode(ops) });
  }
  const signed = await Transaction.signAndFinalize(builder.addMetadata(meta).build(), d.signer);
  const hash = (await grpc().sendTransaction(signed)).toString();
  return { txHash: hash, explorerUrl: explorerTx(hash) };
}
