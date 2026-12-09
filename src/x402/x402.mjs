import { config } from '../config.mjs';
import { verifyPaymentOnChain } from '../chain/payments.mjs';

/** Builds the HTTP 402 body: what to pay, where, in what token. */
export function paymentRequired({ amount, payTo, resource, description }) {
  return {
    x402Version: 1,
    error: 'payment required',
    accepts: [{ scheme: 'exact', network: `concordium-${config.network}`, asset: config.plt.tokenId, decimals: config.plt.decimals, maxAmountRequired: String(amount), payTo, resource, description }],
  };
}

/**
 * Facilitator step. The client pays on chain FIRST, then retries with X-PAYMENT = base64(JSON{ txHash }).
 * We look the transaction up on chain; nothing is trusted from the header except the hash.
 */
export async function checkPayment(headerValue, { amount, payTo }) {
  if (!headerValue) return { ok: false, reason: 'missing X-PAYMENT header' };
  let txHash;
  try { txHash = JSON.parse(Buffer.from(headerValue, 'base64').toString('utf8')).txHash; } catch { return { ok: false, reason: 'malformed X-PAYMENT header' }; }
  if (!/^[0-9a-f]{64}$/i.test(txHash || '')) return { ok: false, reason: 'txHash must be 64 hex chars' };
  if (config.simulatePayments && txHash.toLowerCase().startsWith('00'.repeat(4))) return { ok: true, simulated: true, txHash, paid: Number(amount) };
  try { return { ...(await verifyPaymentOnChain(txHash, { payTo, minAmount: amount })), txHash, simulated: false }; }
  catch (e) { return { ok: false, reason: `chain lookup failed: ${e.message}`, txHash }; }
}
