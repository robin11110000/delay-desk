# Submission: Delay Desk

## Description
Delay Desk is an accountable agent market for flight delays. A forecaster agent prices the risk, an oracle agent resolves each policy from two independent ADS-B networks plus the FAA feed, and an underwriter agent sells parametric delay cover over x402 and pays out automatically. Buyers prove they are 18+ with a Concordium zero-knowledge proof, pay from their own Concordium wallet with a sponsored transaction, and every policy term, evidence bundle and identity check is anchored on chain. Each agent is a registered, badged agent in the Concordium Agent Registry so counterparties can verify who is accountable. Cover is parametric insurance with an objective trigger, not a wager.

## Code
https://github.com/robin11110000/delay-desk

## Live demo
See the link in the repository description. Judge walkthrough: README, "For judges".

## Concordium components used
- Agent Registry (CIS-8004) and Verified by Concordium badge (three agents; live verification in the app)
- Verify and Access: zero-knowledge age proof via the browser wallet; request and audit record anchored on chain
- x402 payments (402 challenge, on-chain payment, verified from chain, memo-bound to the quote)
- Sponsored transactions (desk pays the buyer's network fee)
- `register_data` anchoring (policy terms, evidence bundles, hash-chained audit log)
- On-chain settlement transfers (payouts, refunds); PLT support built in
- Owner-level forecaster records; EU AI Act Article 12 style logging

## Testnet link
CCDScan links for the desk account, agent registrations, anchors and every policy are shown in the app (Agents & audit, My policies).

## Path to mainnet
1. Register the agents on mainnet; publish badges. 2. Add a licensed schedule feed as a third source and train forecasters on historical on-time data. 3. Move premiums into Protocol-Level Locks when live. 4. Insurance-distribution review per jurisdiction; ZK jurisdiction gate. 5. Database, rate limiting, monitoring.
