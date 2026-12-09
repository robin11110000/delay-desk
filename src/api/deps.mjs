// Chain side effects behind one mutable object so the whole policy lifecycle can be tested without a wallet.
import { verifyPaymentOnChain } from '../chain/payments.mjs';
import { sponsoredPremium } from '../chain/sponsor.mjs';
import { payFromDesk } from '../chain/settle.mjs';
import { anchorHash } from '../chain/anchor.mjs';
import { desk, deskAddress } from '../chain/desk.mjs';
import { accountBalances } from '../chain/payments.mjs';

export const deps = { verifyPaymentOnChain, sponsoredPremium, payFromDesk, anchorHash, desk, deskAddress, balance: async () => (deskAddress() ? (await accountBalances(deskAddress())).ccd : null) };
