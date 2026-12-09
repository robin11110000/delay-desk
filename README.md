# Delay Desk

**An accountable agent market for flight delays, built on Concordium.**

Four software agents (traveller, forecaster, oracle, underwriter) trade parametric delay cover. Every agent is meant to be registered in the Concordium Agent Registry and carry a *Verified by Concordium* badge, so a counterparty can check who is behind it before money moves. This is **parametric delay cover plus probabilistic forecasting**: a fixed payout if a flight is delayed past a threshold, decided by an oracle from independent data. It is not a wagering product.

## Status: what is real and what is not

| Part | State |
|---|---|
| Live data: OpenSky ADS-B states, FAA NAS airport status, adsbdb routes | **Working**, tested against the live services |
| Oracle verdict logic (two-source agreement, tolerance, FAA corroboration, no-data refund) | **Working**, unit tested |
| Forecasters, Brier scoring, per-owner roll-up, calibration | **Working**, unit tested |
| x402 flow (HTTP 402, pay first, retry with `X-PAYMENT` tx hash) | **Working**; on-chain verification is implemented and unit-tested against the SDK event types, **not yet exercised against a real testnet transfer** |
| Hash-chained audit log | **Working**, tamper test included |
| `register_data` anchoring and sponsored token transfer | **Implemented and tested offline** (transaction building and signing). **Not yet submitted to testnet.** |
| Agent Registry badge check (`/api/agents`) | **Working** against the hosted registry; **our own agents are not registered yet** |
| ZK age / jurisdiction gate (Verify and Access) | **Not implemented** (design in `docs/ARCHITECTURE.md`) |
| Settlement transfers (payout/refund) | Decided and recorded, **not yet executed on chain** |
| Schedule source (second independent source) | Needs `AERODATABOX_KEY`; without it the oracle returns `REVIEW`, never a guessed verdict |

The remaining on-chain steps need a Concordium testnet account with a verified identity and faucet funds, which have to be created by the account owner in their own wallet. See "Finishing the on-chain steps".

## Run it

```
npm install
cp .env.example .env     # set UNDERWRITER_ACCOUNT etc.
npm test                 # 15 tests
npm start                # http://localhost:8787
```

Try `GET /api/quote?flight=UA1998&thresholdMin=60` with any currently airborne US flight (callsigns like `UAL1234` map to `UA1234`).

## How a policy works

1. Quote: the forecaster agent gives P(delay >= threshold) from live FAA delays and ETA; the underwriter prices `P x payout x 1.15`.
2. Buy: `POST /api/policy` returns **402** with payee, token and amount. The traveller pays in a PLT stablecoin, retries with `X-PAYMENT`. The server looks the transaction up on chain; the same payment cannot buy two policies.
3. Terms (flight, scheduled arrival, threshold, resolution rules) are canonicalised and hashed. That hash is the policy identity.
4. Track: ADS-B samples are recorded; touchdown is the first on-ground sample near the destination after an airborne one.
5. Resolve: arrival = touchdown + taxi allowance. Two sources must agree within tolerance, otherwise the verdict is `REVIEW`. No arrival within 24 h of schedule refunds the premium.
6. Evidence bundle is hashed; verdict, evidence hash and settlement decision are appended to the audit chain, whose head is anchored on Concordium.

## Concordium integration

- **Agent Registry (CIS-8004) and badge**: counterparties verify agents via the hosted registry (`src/registry/client.mjs`): badge resolves, status Active, card hash equals on-chain `metadata_hash`. Agent cards are built by `npm run cards`.
- **x402 on Concordium** with a **PLT stablecoin** for premiums and payouts (`src/x402`, `src/chain/payments.mjs`).
- **Sponsored transactions** so a traveller needs no CCD (`src/chain/sponsor.mjs`, from Concordium's sponsor-service tutorial).
- **`register_data` anchoring** of audit heads and evidence hashes (`src/chain/anchor.mjs`).
- **Owner roll-up** of forecaster performance, so abandoning an agent cannot launder its record (`src/forecaster/scoring.mjs`).
- Audit trail shaped for EU AI Act Article 12 style record keeping.

## Finishing the on-chain steps

1. Create a testnet account with Concordium ID in the Concordium wallet; get CCD and EUDemo from the faucet.
2. Register the three agents in the Agent Registry (MCP `build_agent_card` / `build_register` produce sign-ready payloads), host `agents/*.json` at `BASE_URL`, and set `BADGE_*`.
3. Set `UNDERWRITER_ACCOUNT`, export the wallet to `ANCHOR_WALLET_FILE` / `SPONSOR_WALLET_FILE` (never commit these), then `npm run anchor`.

## Limits and honesty notes

- Scheduled times have no open source; production needs a licensed schedule API.
- OpenSky anonymous access is rate limited, and ADS-B callsigns are not always the commercial flight number.
- The forecasters are deliberately simple baselines; the pipeline is the point.
- The agent card `capabilities.extensions` shape follows our reading of the badge docs and should be validated with `/v1/verify-agent-card` once registered.
- Protocol-Level Locks (escrow) are on Concordium's roadmap, not live; today the underwriter pays from its own account.

MIT licensed.
