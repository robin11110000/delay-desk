# Submission: Delay Desk (Concordium Trusted Agents Hackathon)

## Description
Delay Desk is an accountable agent market for flight delays. A forecaster agent prices risk from live ADS-B and FAA data, an underwriter agent sells parametric delay cover over x402 in a PLT stablecoin, and an oracle agent resolves each policy from independent sources and publishes hashed evidence. Each agent is designed to carry a Verified by Concordium badge so a counterparty can check the accountable owner before paying. Decisions are written to a hash-chained audit log whose head is anchored on Concordium with `register_data`, giving EU AI Act Article 12 style traceability.

## Code
https://github.com/robin11110000/delay-desk

## Concordium components used
- Agent Registry (CIS-8004) and Verified by Concordium badge: counterparty verification via the hosted registry service
- x402 payments in a Protocol-Level Token (EUDemo on testnet)
- Sponsored transactions (traveller needs no CCD)
- `register_data` anchoring of audit heads and evidence hashes
- Agent Card (ERC-8004 / A2A) with the badge extension
- Planned: Verify and Access ZK proofs for age and jurisdiction

## Current state (stated plainly)
Working and tested: live data oracle, verdict rules, forecasting and scoring, x402 402 flow, audit chain, transaction building/signing offline, registry badge verification against the live service. Not yet done: our own agent registration, a real testnet payment and anchor, ZK gate, executing settlement transfers. See README "Status".

## Path to mainnet
1. Register agents on mainnet and publish badges. 2. Replace OpenSky anonymous access and add a licensed schedule feed. 3. Train forecasters on historical on-time data. 4. Move to Protocol-Level Locks for premium escrow when live. 5. Regulatory review for insurance distribution per jurisdiction; add the ZK jurisdiction gate. 6. Replace the JSON store with a database and add rate limiting/monitoring.

## Testnet link
Add the CCDExplorer link of the first `register_data` anchor or agent registration transaction here once submitted.

## Demo video, slides, live demo
See `DEMO_SCRIPT.md` and `SLIDES.md`. Live demo: run `npm start`.
