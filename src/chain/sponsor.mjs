import { readFileSync } from 'node:fs';
import { AccountAddress, TransactionExpiry, parseWallet, buildAccountSigner } from '@concordium/web-sdk';
import { Transaction } from '@concordium/web-sdk/transactions';
import { TokenId, TokenOperationType, TokenAmount, CborMemo, Cbor, CborAccountAddress } from '@concordium/web-sdk/plt';
import { grpc } from './client.mjs';

/**
 * Sponsored transfer, following Concordium's "Set up a sponsor service" tutorial: the sender signs the
 * token transfer, the sponsor co-signs and pays the CCD fee, so the user needs no CCD.
 * Returns a sponsor-signed transaction (JSON) for the sender's wallet to co-sign and submit.
 */
export async function sponsorTokenTransfer({ sender, recipient, amount, tokenId, decimals, memo = 'Delay Desk', walletFile = process.env.SPONSOR_WALLET_FILE }) {
  if (!walletFile) throw new Error('SPONSOR_WALLET_FILE is not set: sponsoring needs the sponsor wallet export (see README)');
  const wallet = parseWallet(readFileSync(walletFile, 'utf8'));
  const sponsorAccount = AccountAddress.fromBase58(wallet.value.address);
  const sponsorSigner = buildAccountSigner(wallet);
  const senderAddress = AccountAddress.fromBase58(sender);
  const ops = [{ [TokenOperationType.Transfer]: {
    amount: TokenAmount.fromDecimal(parseFloat(amount), decimals),
    recipient: CborAccountAddress.fromAccountAddress(AccountAddress.fromBase58(recipient)),
    memo: CborMemo.fromString(memo),
  } }];
  const nonce = await grpc().getNextAccountNonce(senderAddress);
  const sponsorable = Transaction.tokenUpdate({ tokenId: TokenId.fromString(tokenId), operations: Cbor.encode(ops) })
    .addMetadata({ sender: senderAddress, nonce: nonce.nonce, expiry: TransactionExpiry.futureMinutes(5) })
    .addSponsor(sponsorAccount)
    .build();
  const sponsored = await Transaction.sponsor(sponsorable, sponsorSigner);
  return JSON.parse(JSON.stringify(Transaction.toJSON(sponsored), (_, v) => (typeof v === 'bigint' ? (v <= Number.MAX_SAFE_INTEGER ? Number(v) : v.toString()) : v)));
}
