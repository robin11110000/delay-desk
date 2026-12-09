import { TransactionHash, TransactionStatusEnum } from '@concordium/web-sdk';
import { TokenAmount } from '@concordium/web-sdk/plt';
import { grpc } from './client.mjs';
import { config } from '../config.mjs';

/** Pure check of a finalized transaction summary against what the x402 payment requires. */
export function summaryPays(summary, { payTo, tokenId, minAmount, decimals }) {
  if (!summary || summary.type !== 'accountTransaction' || summary.transactionType !== 'tokenUpdate') return { ok: false, reason: 'not a token update transaction' };
  for (const ev of summary.events || []) {
    if (!ev || ev.tag !== 'TokenTransfer') continue;
    if (String(ev.tokenId) !== tokenId) continue;
    const to = String(ev.to?.address ?? ev.to ?? '');
    if (to !== payTo) continue;
    const paid = Number(TokenAmount.toDecimal(ev.amount));
    if (paid + 1e-9 >= Number(minAmount)) return { ok: true, paid, from: String(ev.from?.address ?? ev.from ?? ''), memo: ev.memo ? String(ev.memo) : null };
    return { ok: false, reason: `underpaid: ${paid} < ${minAmount}` };
  }
  return { ok: false, reason: 'no matching token transfer to the payee' };
}

/** Looks the transaction up on chain and verifies it. The facilitator step of x402. */
export async function verifyPaymentOnChain(txHashHex, { payTo, tokenId = config.plt.tokenId, minAmount, decimals = config.plt.decimals }) {
  const status = await grpc().getBlockItemStatus(TransactionHash.fromHexString(txHashHex));
  if (status.status === TransactionStatusEnum.Received) return { ok: false, pending: true, reason: 'transaction received but not yet in a block' };
  const summary = status.outcome?.summary;
  if (status.status === TransactionStatusEnum.Committed) return { ...summaryPays(summary, { payTo, tokenId, minAmount, decimals }), finalized: false };
  return { ...summaryPays(summary, { payTo, tokenId, minAmount, decimals }), finalized: true };
}
