import { detectConcordiumProvider } from '@concordium/browser-wallet-api-helpers';

export type Wallet = { provider: any; account: string; chain?: string };
let providerPromise: Promise<any> | null = null;

export function getProvider(): Promise<any> {
  providerPromise ||= detectConcordiumProvider(4000);
  return providerPromise.catch((e) => { providerPromise = null; throw e; });
}

export async function connectWallet(): Promise<Wallet> {
  let provider: any;
  try { provider = await getProvider(); } catch { throw new Error('NO_WALLET'); }
  const account = await provider.connect();
  if (!account) throw new Error('Connection was cancelled in the wallet.');
  const chain = await provider.getSelectedChain?.().catch(() => undefined);
  return { provider, account, chain };
}

export const onWalletEvents = (provider: any, handlers: { account: (a?: string) => void; chain: (c: string) => void; disconnect: () => void }) => {
  provider.on?.('accountChanged', handlers.account);
  provider.on?.('accountDisconnected', handlers.disconnect);
  provider.on?.('chainChanged', handlers.chain);
};

/** Zero-knowledge identity proof: the wallet shows the request, the user approves, a presentation comes back. */
export async function proveIdentity(w: Wallet, request: any) {
  const { VerificationRequestV1 } = await import('@concordium/web-sdk');
  const vp = await w.provider.requestVerifiablePresentationV1(VerificationRequestV1.fromJSON(request));
  return JSON.parse(JSON.stringify(vp));
}

/** Sends the sponsor-signed premium payment through the wallet. The user signs; the desk pays the fee. */
export async function sendSponsored(w: Wallet, sponsoredTransaction: any): Promise<string> {
  const { Transaction } = await import('@concordium/web-sdk/transactions');
  const parsed = Transaction.signableFromJSON(sponsoredTransaction);
  return w.provider.sendSponsoredTransaction(w.account, parsed);
}

export const isTestnetChain = (chain?: string, genesis?: string) => !chain || !genesis || chain.toLowerCase().includes('testnet') || chain.includes(genesis.slice(0, 8));

/** Diagnostics: loads the Concordium SDK in this browser and round-trips the same objects the real flow uses. */
export async function sdkSelfTest() {
  const out: { name: string; ok: boolean; detail?: string }[] = [];
  const step = async (name: string, fn: () => Promise<string | void>) => { try { out.push({ name, ok: true, detail: (await fn()) || undefined }); } catch (e: any) { out.push({ name, ok: false, detail: e?.message }); } };
  const sdk: any = await import('@concordium/web-sdk');
  const { Transaction } = await import('@concordium/web-sdk/transactions');
  const A = '3kBx2h5Y2veb4hZgAJWPrr8RyQESKm5TjzF3ti1QQ4VSYLwK1G', D = '4DDvjwdcLmTy1Ar9FCKKPMiABrS261TvyXJGr4n4ypuuogXeFF';
  await step('Concordium SDK loads', async () => `${Object.keys(sdk).length} exports`);
  await step('Sponsored payment parses back into a signable transaction', async () => {
    const b = Transaction.transfer({ toAddress: sdk.AccountAddress.fromBase58(D), amount: sdk.CcdAmount.fromMicroCcd(2_500_000n) }, new sdk.DataBlob(new Uint8Array(32)));
    const s = b.addMetadata({ sender: sdk.AccountAddress.fromBase58(A), nonce: sdk.SequenceNumber.create(1n), expiry: sdk.TransactionExpiry.futureMinutes(5) }).addSponsor(sdk.AccountAddress.fromBase58(D)).build();
    const sp = await Transaction.sponsor(s, sdk.buildBasicAccountSigner('11'.repeat(32)));
    const json = JSON.parse(JSON.stringify(Transaction.toJSON(sp), (_: string, v: any) => (typeof v === 'bigint' ? Number(v) : v)));
    Transaction.signableFromJSON(json);
  });
  await step('Verification request (zero-knowledge) parses', async () => {
    const ids = [0, 1].map((i) => new sdk.IdentityProviderDID('Testnet', i));
    const claims = sdk.VerificationRequestV1.claimsBuilder().addAccountOrIdentityClaims(ids, (b: any) => b.addMinimumAge(18)).getClaims();
    const ctx = sdk.VerificationRequestV1.createSimpleContext(new Uint8Array(32), A, location.host, 'self-test');
    const r = sdk.VerificationRequestV1.create(ctx, claims, sdk.TransactionHash.fromHexString('ab'.repeat(32)));
    sdk.VerificationRequestV1.fromJSON(JSON.parse(JSON.stringify(r.toJSON())));
  });
  let provider = 'not found';
  try { await getProvider(); provider = 'detected'; } catch { /* none */ }
  out.push({ name: 'Concordium wallet extension', ok: provider === 'detected', detail: provider === 'detected' ? 'detected' : 'not detected in this browser' });
  return out;
}
