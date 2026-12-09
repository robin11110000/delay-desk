import { randomBytes, randomUUID } from 'node:crypto';
import { IdentityProviderDID, VerificationRequestV1, VerifiablePresentationV1, VerificationAuditRecordV1 } from '@concordium/web-sdk';
import { grpc, explorerTx } from './client.mjs';
import { desk } from './desk.mjs';
import { config } from '../config.mjs';

/** Claims requested from the judge's identity: age >= minAge (zero knowledge range proof) and optionally EU residency. */
export function buildClaims() {
  const idps = config.idpIndexes.map((i) => new IdentityProviderDID(config.network === 'mainnet' ? 'Mainnet' : 'Testnet', i));
  return VerificationRequestV1.claimsBuilder().addAccountOrIdentityClaims(idps, (b) => {
    b.addMinimumAge(config.minAge);
    if (config.requireEU) b.addEUResidency();
  }).getClaims();
}

/** Step 1 (Verify and Access): create the request and anchor it on chain from the desk account. Remember it: only requests WE issued are accepted back. */
export async function createRequest({ account, store }) {
  const d = desk();
  if (!d) throw new Error('desk wallet is not configured');
  const context = VerificationRequestV1.createSimpleContext(randomBytes(32), account, new URL(config.baseUrl).host, `Prove you are ${config.minAge}+ to buy delay cover`);
  const request = await VerificationRequestV1.createAndAnchor(grpc(), { sender: d.account, signer: d.signer }, context, buildClaims(), { merchant: 'Delay Desk' });
  const anchorTx = request.transactionRef.toString();
  store.data.gates = (store.data.gates || []).filter((g) => Date.now() - g.issuedAt < 3_600_000).concat({ anchorTx, account, issuedAt: Date.now(), used: false });
  return { request: request.toJSON(), anchorTx, explorerUrl: explorerTx(anchorTx) };
}

/** Step 2: verify the wallet's zero-knowledge presentation against OUR request and anchor the audit record on chain. */
export async function checkPresentation({ request, presentation, account, store }) {
  const d = desk();
  if (!d) throw new Error('desk wallet is not configured');
  const anchorTx = request?.transactionRef;
  const issued = (store.data.gates || []).find((g) => g.anchorTx === anchorTx && g.account === account);
  if (!issued) return { ok: false, reason: 'unknown verification request (not issued by this desk for this account)' };
  if (issued.used) return { ok: false, reason: 'verification request already used' };
  if (Date.now() - issued.issuedAt > 15 * 60_000) return { ok: false, reason: 'verification request expired' };
  const req = VerificationRequestV1.fromJSON(request);
  const vp = VerifiablePresentationV1.fromJSON(presentation);
  const res = await VerificationAuditRecordV1.createAndAnchor(randomUUID(), req, vp, grpc(), { metadata: { sender: d.account, signer: d.signer }, info: { merchant: 'Delay Desk' } }, { network: config.network === 'mainnet' ? 'Mainnet' : 'Testnet' });
  if (res.type !== 'success') return { ok: false, reason: `proof rejected: ${res.error?.message ?? 'verification failed'}` };
  issued.used = true;
  const t = res.result.anchorTransactionRef.toString();
  return { ok: true, requestAnchorTx: anchorTx, auditAnchorTx: t, explorerUrl: explorerTx(t) };
}
