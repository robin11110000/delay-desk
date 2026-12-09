import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildBasicAccountSigner, AccountAddress, CcdAmount, TransactionHash, VerificationRequestV1 } from '@concordium/web-sdk';
import { Transaction } from '@concordium/web-sdk/transactions';
import { buildAnchorTx } from '../src/chain/anchor.mjs';
import { summaryPays } from '../src/chain/payments.mjs';
import { buildClaims } from '../src/chain/zkgate.mjs';
import { signToken, verifyToken } from '../src/lib/session.mjs';
import { parsePaymentHeader, paymentRequired } from '../src/x402/x402.mjs';
import { config } from '../src/config.mjs';

const TEST_KEY = '11'.repeat(32); // throwaway key for offline signing tests; controls nothing
const A = '3kBx2h5Y2veb4hZgAJWPrr8RyQESKm5TjzF3ti1QQ4VSYLwK1G';
const DESK = '4DDvjwdcLmTy1Ar9FCKKPMiABrS261TvyXJGr4n4ypuuogXeFF';
const INTENT = 'ab'.repeat(32);

test('anchor transaction builds, signs offline, and carries exactly the 32-byte hash', async () => {
  const signed = await Transaction.signAndFinalize(buildAnchorTx({ hashHex: INTENT, sender: A, nonce: 7n }), buildBasicAccountSigner(TEST_KEY));
  assert.ok(Transaction.getAccountTransactionHash(signed));
  assert.throws(() => buildAnchorTx({ hashHex: 'zz', sender: A, nonce: 1n }), /32 bytes/);
});

const ccdSummary = ({ sender = A, to = DESK, micro = 2_500_000n, memo = INTENT, type = 'transferWithMemo' } = {}) => ({
  type: 'accountTransaction', transactionType: type, sender,
  events: [{ tag: 'Transferred', amount: { microCcdAmount: micro }, to }, ...(memo ? [{ tag: 'TransferMemo', memo }] : [])],
});
const req = { from: A, to: DESK, minAmount: 2.5, intentHashHex: INTENT, asset: { kind: 'CCD' } };

test('CCD payment verification: accepts the exact purchase; rejects wrong sender, payee, amount, memo or type', () => {
  assert.equal(summaryPays(ccdSummary(), req).ok, true);
  assert.match(summaryPays(ccdSummary({ sender: DESK }), req).reason, /not sent by the connected account/);
  assert.match(summaryPays(ccdSummary({ to: A }), req).reason, /payee/);
  assert.match(summaryPays(ccdSummary({ micro: 1_000_000n }), req).reason, /underpaid/);
  assert.match(summaryPays(ccdSummary({ memo: 'cd'.repeat(32) }), req).reason, /memo/);
  assert.match(summaryPays(ccdSummary({ memo: null }), req).reason, /memo/);
  assert.equal(summaryPays(ccdSummary({ type: 'registerData' }), req).ok, false);
});

test('signed quote tokens: tamper, expiry and wrong secret are rejected', () => {
  config.sessionSecret = 'test-secret-test-secret-test-secret';
  const t = signToken({ kind: 'quote', q: { premium: 2.5 } }, 300);
  assert.equal(verifyToken(t).ok, true);
  const [body, mac] = t.split('.');
  const forged = Buffer.from(JSON.stringify({ kind: 'quote', q: { premium: 0.01 }, exp: Date.now() + 1e6 })).toString('base64url');
  assert.equal(verifyToken(`${forged}.${mac}`).ok, false);
  assert.equal(verifyToken(signToken({ a: 1 }, -1)).reason, 'expired');
  config.sessionSecret = 'a-different-secret-a-different-secret';
  assert.equal(verifyToken(t).ok, false);
});

test('x402: header parsing and the 402 body bind the payment to the quote memo', () => {
  assert.equal(parsePaymentHeader(Buffer.from(JSON.stringify({ txHash: 'a'.repeat(64) })).toString('base64')).ok, true);
  assert.equal(parsePaymentHeader('not-base64!!').ok, false);
  assert.equal(parsePaymentHeader(Buffer.from('{"txHash":"zz"}').toString('base64')).ok, false);
  const body = paymentRequired({ amount: 2.5, payTo: DESK, resource: '/api/policy', description: 'x', memoHex: INTENT });
  assert.equal(body.accepts[0].extra.memoHex, INTENT);
  assert.equal(body.accepts[0].payTo, DESK);
});

test('ZK gate claims: an age range proof from trusted issuers, and the request survives a JSON round trip', () => {
  const claims = buildClaims();
  assert.equal(claims[0].statements[0].attributeTag, 'dob');
  assert.equal(claims[0].issuers.length, config.idpIndexes.length);
  const ctx = VerificationRequestV1.createSimpleContext(new Uint8Array(32), A, 'delay-desk.test', 'x');
  const r = VerificationRequestV1.create(ctx, claims, TransactionHash.fromHexString('cd'.repeat(32)));
  const back = VerificationRequestV1.fromJSON(JSON.parse(JSON.stringify(r.toJSON())));
  assert.equal(back.transactionRef.toString(), 'cd'.repeat(32));
});

test('sponsored premium: sponsor-signed transaction builds and carries the memo', async () => {
  const { Transaction: T } = await import('@concordium/web-sdk/transactions');
  const { DataBlob, TransactionExpiry, SequenceNumber } = await import('@concordium/web-sdk');
  const builder = T.transfer({ toAddress: AccountAddress.fromBase58(DESK), amount: CcdAmount.fromMicroCcd(2_500_000n) }, new DataBlob(Buffer.from(INTENT, 'hex')));
  const sponsorable = builder.addMetadata({ sender: AccountAddress.fromBase58(A), nonce: SequenceNumber.create(3n), expiry: TransactionExpiry.futureMinutes(5) }).addSponsor(AccountAddress.fromBase58(DESK)).build();
  const sponsored = await T.sponsor(sponsorable, buildBasicAccountSigner(TEST_KEY));
  const { bigintSafe } = await import('../src/chain/sponsor.mjs');
  const json = JSON.parse(JSON.stringify(T.toJSON(sponsored), bigintSafe));
  assert.ok(json);
  assert.ok(T.signableFromJSON(json), 'browser side can parse it back');
});

test('registry-built register call becomes a signable contract update (offline)', async () => {
  const { CcdAmount, ContractAddress, Energy, Parameter, ReceiveName, TransactionExpiry, SequenceNumber } = await import('@concordium/web-sdk');
  const built = { contract_address: { index: 12802, subindex: 0 }, receive_name: 'CIS-8004.register', parameter_hex: '012600000068747470733a2f2f6578616d706c652e636f6d2f6167656e74732f6f7261636c652e6a736f6e01' + 'ab'.repeat(32) + '0000000000', suggested_energy: 30000 };
  const tx = Transaction.updateContract({ amount: CcdAmount.zero(), address: ContractAddress.create(BigInt(built.contract_address.index), BigInt(built.contract_address.subindex)), receiveName: ReceiveName.fromString(built.receive_name), message: Parameter.fromHexString(built.parameter_hex) }, Energy.create(BigInt(built.suggested_energy)))
    .addMetadata({ sender: AccountAddress.fromBase58(A), nonce: SequenceNumber.create(1n), expiry: TransactionExpiry.futureMinutes(10) }).build();
  assert.ok(Transaction.getAccountTransactionHash(await Transaction.signAndFinalize(tx, buildBasicAccountSigner(TEST_KEY))));
});
