# Delay Desk

**Flight-delay cover from verified AI agents, paid from your own Concordium wallet.**

Pick a flight that is in the air right now. A **forecaster agent** prices the risk, an **oracle agent** watches the aircraft on two independent ADS-B networks (adsb.lol and OpenSky) plus the FAA feed, and an **underwriter agent** sells you cover and pays you automatically if the plane lands late. Each agent is registered in the Concordium Agent Registry, so you can check who is accountable before you pay. It is parametric insurance with an objectively measured trigger, not a wager.

> **Live app:** see the link in the repository description or `SUBMISSION.md`. **Testnet only.**

## For judges: try it in 5 minutes

**You need:** Chrome/Brave/Edge, the **Concordium Wallet for Web** extension set to **Testnet**, and a testnet account with some CCD.

1. **Wallet.** Install the extension, create a wallet, pick Testnet, create an account. In the wallet: *Accounts -> your account -> Activity -> Request CCD* gives a one-time 20,000 test CCD. (Judges who already hold a testnet account can use it.)
2. **Open the app** and press **Connect wallet**. The header shows your account.
3. **Prove 18+ with zero knowledge.** Press the button; your wallet shows the request and returns a proof. We learn only "yes". The request and the audit record are anchored on chain (links appear).
4. **Pick a flight** from the live list. Choose one landing in **12 to 40 minutes** to see the whole loop. Choose a threshold (how many minutes late counts).
5. **Get a quote.** You see the live route and ETA, FAA conditions, both forecasters' probabilities, the premium, the payout and the terms hash.
6. **Pay.** The app shows the **HTTP 402** challenge from the underwriter, then your wallet asks you to sign a **sponsored transfer** (the desk pays the network fee). The server reads the transaction from the chain, checks sender, payee, amount and a memo that binds it to this quote, issues the policy and anchors its terms hash.
7. **Watch it resolve** under **My policies**. The oracle samples the aircraft every 5 minutes (or press **Check the aircraft now**). Outcomes: *late* pays you on chain; *on time* pays nothing; sources that disagree go to *review*; no data refunds the premium. Every payment, anchor and payout links to CCDScan.
8. **Verify the agents** under **Agents & audit**: registry status, the card hash against the chain, the forecaster leaderboard (Brier score per owner), anchors and the hash-chained audit log.

*Stuck?* The **Judge guide** tab has a *browser self-test* (checks the SDK, the payment and identity objects, and wallet detection) and a *deployment health* table. If a flight shows no ETA, refresh the list.

## What is on chain

| Concordium feature | How Delay Desk uses it |
|---|---|
| **Agent Registry (CIS-8004) + Verified by Concordium badge** | Oracle, underwriter and forecaster are registered agents; the app verifies them live against the hosted registry (owner, Active, card hash equals on-chain `metadata_hash`). |
| **Verify and Access (ZK proofs)** | Buying requires a zero-knowledge proof of age >= 18 (optionally EU residency). The desk anchors the verification request, verifies the wallet's presentation with the SDK and anchors the audit record. |
| **x402 payments** | `POST /api/policy` answers `402` with payee, amount and memo; the client pays on chain, retries with `X-PAYMENT` (tx hash); the server verifies from the chain, binds payment to quote, rejects replays. |
| **Sponsored transactions** | The desk co-signs and pays the fee for the buyer's payment (protocol-level sponsoring). Buyers need no spare CCD for fees. |
| **`register_data` anchoring** | Policy terms hash, evidence-bundle hash and identity checks are written to chain. |
| **Real settlement** | Payouts and refunds are on-chain transfers from the desk account (CCD by default, a PLT if configured). |
| **Owner roll-up** | Forecaster records are scored (Brier) per owner account, so dropping a bad agent cannot reset its record. |
| **EU AI Act Art. 12 style logging** | Every automated decision that moved money is in a hash-chained audit log whose hashes are anchored on chain. |

## How a policy resolves

- The **baseline** is the touchdown time predicted from live position and speed when you buy (plus an 8 minute taxi allowance). Cover pays if the aircraft lands at least *threshold* minutes after that.
- Touchdown is detected from each ADS-B source separately (airborne to on-ground near the destination; if coverage ends low and near the airport, landing is inferred and flagged).
- **Two sources must agree** within 10 minutes. Otherwise `REVIEW`; an unresolved review refunds the premium after 6 hours; no observation within 24 hours refunds it too. A single-source delay without FAA corroboration never pays silently.
- The terms (including these rules) are hashed and anchored when the policy is issued, so the rules cannot change afterwards.

## Risk controls (the desk is the counterparty)
The desk pays claims from its own balance, so quoting is gated by `src/risk.mjs`: open payouts are capped at 60% of the desk balance, a reserve floor is kept, open policies per destination airport are capped (storms and ground stops delay many flights at once), open policies per wallet are capped and purchases close 12 minutes before the predicted landing (informed late buyers). The **Agents & audit** tab shows balance, worst case, concentration, capacity and the realised loss ratio. All limits are env vars (`MAX_EXPOSURE_RATIO`, `MAX_OPEN_PER_AIRPORT`, `MAX_OPEN_PER_WALLET`, `MIN_ETA_MIN`, `RESERVE_FLOOR_CCD`). Storage writes are compare-and-set, and settlement claims a policy before paying, so a race can neither lose a policy nor pay twice.

## Honest limits
- Forecasters are simple, transparent heuristics (a prior plus FAA delays); the accountability pipeline is the point.
- ADS-B is community data: coverage gaps are handled conservatively (review/refund) but not eliminated. Scheduled-time data has no open source, hence the ETA-at-purchase baseline.
- Quotes are signed (HMAC) and short lived; identity passes bind to the wallet that proved them in this browser session.
- Testnet CCD has no value. Protocol-Level Locks (escrow) are on Concordium's roadmap, not live; the desk pays from its own account.
- Custom PLTs need issuance by the Concordium team and many testnet PLTs have allow lists, so CCD is the default asset; PLT support is built in (`PAYMENT_ASSET=PLT`).

## Run it yourself
```
npm install
cp .env.example .env      # see DEPLOY.md for every value
npm test                  # 35 tests: verdict rules, touchdown, payments, ZK request, sponsoring, lifecycle (stubbed chain), risk caps, storage races
npm run build && npm start   # http://localhost:8787
npm run doctor            # checks wallet, funds, storage, registry, agents
```
Deploy to Vercel: see **DEPLOY.md**. Architecture: `docs/ARCHITECTURE.md`.

## Repository map
`api/index.mjs` Vercel entry · `src/api` router + settlement · `src/chain` payments, sponsor, settle, anchor, ZK gate · `src/oracle` touchdown + verdict + sources · `src/forecaster` models + scoring · `web/` React UI · `scripts/` doctor + agent registration · `.github/workflows` tests + 5-minute settlement tick.

MIT licensed.
