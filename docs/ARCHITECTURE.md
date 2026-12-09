# Architecture

```
Judge's wallet (Concordium Wallet for Web)
   │  connect · requestVerifiablePresentationV1 (ZK age) · sendSponsoredTransaction
   ▼
React app (Vercel static)  ──/api/*──▶  one serverless function (api/index.mjs → src/api/router.mjs)
                                          │
        ┌─────────────────────────────────┼──────────────────────────────────────────┐
        ▼                                 ▼                                          ▼
 Underwriter                        Oracle                                  Concordium testnet
 quote lock (HMAC)                  adsb.lol + OpenSky tracks               gRPC node:
 sponsor-signed premium tx          FAA NAS status                          read payments, send payouts,
 x402: 402 → pay → X-PAYMENT        touchdown per source                    register_data anchors,
 policy + terms hash                verdict (2 sources must agree)          ZK request / audit anchors
        │                                 │                                          ▲
        └──────────── Redis (Upstash) ────┴── hash-chained audit log ── anchors ─────┘
GitHub Actions tick (5 min) → POST /api/cron/run → sample, resolve, settle
```

## Trust boundaries
- **Payments** are never trusted from the client. The server reads the transaction from the chain and requires: sender = connected account, payee = desk, amount >= premium, memo = the quote's intent hash. A payment hash can buy one policy only.
- **Quotes** are HMAC-signed with an expiry; changing premium or terms invalidates them.
- **Identity**: the desk issues and anchors the verification request, remembers it, and only accepts a presentation for a request it issued, for the same account, once, within 15 minutes. The wallet's proof is verified with the SDK (`VerificationAuditRecordV1.createAndAnchor`), which also checks the request anchor on chain.
- **Terms** (including resolution rules) are hashed and anchored at issue time.
- A verdict that cannot be cross-checked is `REVIEW`, never a guess; reviews and silence resolve to refunds.

## Agents and accounts
One desk account owns the three registered agents and signs payouts, anchors and sponsorship. This keeps the demo to one funded account; the registry model also allows one account per agent or a fleet with keys in CIS-8 (see Concordium's topology guide).

## State
One JSON document in Redis (REST). Fine for demo scale; a policy table in Postgres is the production step. Concurrent writers can overwrite each other, which is why the cron job is the only periodic writer and the desk account's transactions are sent sequentially.

## Production path
Licensed schedule feed as a third source; forecasters trained on historical on-time data; Protocol-Level Locks for premium escrow when live; mainnet registration; insurance-distribution review per jurisdiction; database and rate limiting.
