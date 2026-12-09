import { config, assetLabel } from '../config.mjs';

/** The HTTP 402 body: what to pay, to whom, in what asset, and the memo that binds the payment to this quote. */
export function paymentRequired({ amount, payTo, resource, description, memoHex }) {
  return {
    x402Version: 1, error: 'payment required',
    accepts: [{ scheme: 'exact', network: `concordium-${config.network}`, asset: assetLabel(), decimals: config.asset.kind === 'CCD' ? 6 : config.asset.decimals,
      maxAmountRequired: String(amount), payTo, resource, description, extra: { memoHex, sponsored: true } }],
  };
}

/** `X-PAYMENT` is base64(JSON{ txHash }). Nothing else in it is trusted; the transaction is read from chain. */
export function parsePaymentHeader(value) {
  if (!value) return { ok: false, reason: 'missing X-PAYMENT header' };
  try {
    const txHash = JSON.parse(Buffer.from(value, 'base64').toString('utf8')).txHash;
    return /^[0-9a-f]{64}$/i.test(txHash || '') ? { ok: true, txHash: txHash.toLowerCase() } : { ok: false, reason: 'txHash must be 64 hex characters' };
  } catch { return { ok: false, reason: 'malformed X-PAYMENT header' }; }
}
