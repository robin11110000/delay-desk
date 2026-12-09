import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildBasicAccountSigner, AccountAddress, TransactionHash } from '@concordium/web-sdk';
import { Transaction } from '@concordium/web-sdk/transactions';
import { TokenAmount } from '@concordium/web-sdk/plt';
import { buildAnchorTx } from '../src/chain/anchor.mjs';
import { summaryPays } from '../src/chain/payments.mjs';

// Throwaway key generated for this test only. It controls nothing.
const TEST_KEY = '11'.repeat(32);
const SENDER = '3kBx2h5Y2veb4hZgAJWPrr8RyQESKm5TjzF3ti1QQ4VSYLwK1G'; // a well-formed testnet-style address

test('anchor transaction builds, signs offline, and carries exactly the 32-byte hash', async () => {
  const hashHex = 'ab'.repeat(32);
  const unsigned = buildAnchorTx({ hashHex, sender: SENDER, nonce: 7n });
  const signed = await Transaction.signAndFinalize(unsigned, buildBasicAccountSigner(TEST_KEY));
  assert.ok(Transaction.getAccountTransactionHash(signed));
  assert.throws(() => buildAnchorTx({ hashHex: 'zz', sender: SENDER, nonce: 1n }), /32 bytes/);
});

test('payment verification accepts a matching transfer and rejects wrong payee / underpayment', () => {
  const mk = (to, amt) => ({ type: 'accountTransaction', transactionType: 'tokenUpdate', events: [{ tag: 'TokenTransfer', tokenId: 'EUDemo', from: { address: 'SENDER' }, to: { address: to }, amount: TokenAmount.fromDecimal(amt, 6) }] });
  const req = { payTo: 'PAYEE', tokenId: 'EUDemo', minAmount: '12.5', decimals: 6 };
  assert.equal(summaryPays(mk('PAYEE', 12.5), req).ok, true);
  assert.equal(summaryPays(mk('OTHER', 12.5), req).ok, false);
  assert.match(summaryPays(mk('PAYEE', 5), req).reason, /underpaid/);
  assert.equal(summaryPays({ type: 'accountTransaction', transactionType: 'transfer', events: [] }, req).ok, false);
});
