import { TransactionHash, TransactionStatusEnum } from '@concordium/web-sdk';
import { TokenAmount } from '@concordium/web-sdk/plt';
import { grpc } from './client.mjs';
import { config } from '../config.mjs';

const MICRO = 1_000_000n;
export const toMicro = (ccd) => BigInt(Math.round(Number(ccd) * 1e6));
const str = (x) => String(x?.address ?? x ?? '');

/**
 * Pure check of a transaction summary against what the policy purchase requires:
 * right asset, from the traveller, to the desk, at least the premium, and the memo equals the quote's intent hash
 * (so a payment can never be replayed for a different quote or by a different traveller).
 */
export function summaryPays(summary, { from, to, minAmount, intentHashHex, asset = config.asset }) {
  if (!summary || summary.type !== 'accountTransaction') return { ok: false, reason: 'not an account transaction' };
  if (str(summary.sender) !== from) return { ok: false, reason: 'payment was not sent by the connected account' };
  const events = summary.events || [];
  if (asset.kind === 'CCD') {
    if (!['transfer', 'transferWithMemo'].includes(summary.transactionType)) return { ok: false, reason: `unexpected transaction type ${summary.transactionType}` };
    const t = events.find((e) => e?.tag === 'Transferred');
    if (!t) return { ok: false, reason: 'no transfer event' };
    if (str(t.to) !== to) return { ok: false, reason: 'payee is not the desk account' };
    const paid = BigInt(t.amount?.microCcdAmount ?? t.amount);
    if (paid < toMicro(minAmount)) return { ok: false, reason: `underpaid: ${Number(paid) / 1e6} < ${minAmount}` };
    const memo = events.find((e) => e?.tag === 'TransferMemo')?.memo;
    if (!memo || memo.toLowerCase().replace(/^0x/, '') !== intentHashHex.toLowerCase()) return { ok: false, reason: 'memo does not match this quote' };
    return { ok: true, paid: Number(paid) / 1e6, from, memo };
  }
  if (summary.transactionType !== 'tokenUpdate') return { ok: false, reason: 'not a token update transaction' };
  const tr = events.find((e) => e?.tag === 'TokenTransfer' && str(e.tokenId) === asset.tokenId && str(e.to) === to);
  if (!tr) return { ok: false, reason: 'no matching token transfer to the desk' };
  const paid = Number(TokenAmount.toDecimal(tr.amount));
  if (paid + 1e-9 < Number(minAmount)) return { ok: false, reason: `underpaid: ${paid} < ${minAmount}` };
  const memo = tr.memo ? Buffer.from(tr.memo.toString?.() ?? '', 'utf8').toString('hex') : '';
  if (!memo.includes(intentHashHex.toLowerCase())) return { ok: false, reason: 'memo does not match this quote' };
  return { ok: true, paid, from, memo };
}

/** Looks the transaction up on chain (polls until it is in a block) and verifies it. The x402 facilitator step. */
export async function verifyPaymentOnChain(txHashHex, expect, { waitMs = 25_000 } = {}) {
  const hash = TransactionHash.fromHexString(txHashHex);
  const deadline = Date.now() + waitMs;
  for (;;) {
    let status;
    try { status = await grpc().getBlockItemStatus(hash); } catch (e) { status = { status: 'unknown', err: e.message }; }
    if (status.status === TransactionStatusEnum.Committed || status.status === TransactionStatusEnum.Finalized) {
      const r = summaryPays(status.outcome?.summary, expect);
      return { ...r, finalized: status.status === TransactionStatusEnum.Finalized, blockHash: status.outcome?.blockHash?.toString?.() };
    }
    if (Date.now() > deadline) return { ok: false, pending: true, reason: 'transaction not in a block yet, retry shortly' };
    await new Promise((r) => setTimeout(r, 2000));
  }
}

export async function accountBalances(address) {
  const { AccountAddress } = await import('@concordium/web-sdk');
  const info = await grpc().getAccountInfo(AccountAddress.fromBase58(address));
  const ccd = Number(info.accountAmount.microCcdAmount) / 1e6;
  const tokens = Object.fromEntries((info.accountTokens || []).map((t) => [String(t.id), t.state?.balance]));
  return { ccd, tokens, nonce: String(info.accountNonce) };
}
