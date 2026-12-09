# Architecture

```
traveller ──402/pay/X-PAYMENT──▶ underwriter ──asks──▶ forecaster
                                      │                    │
                                      ▼                    ▼
                               policy terms hash     FAA + ADS-B features
                                      │
OpenSky ADS-B ─┐                      ▼
FAA NAS feed ──┼──▶ oracle ──▶ verdict + evidence hash ──▶ audit chain ──▶ register_data anchor
Schedule API ──┘
```

## Trust boundaries
- The server trusts nothing in `X-PAYMENT` except the transaction hash; amount, token and payee are read from chain.
- A verdict that cannot be cross-checked is `REVIEW`, not a guess.
- Terms are fixed and hashed at issue time; resolution rules live inside the hashed terms.

## Planned: ZK gate (not implemented)
Use Concordium Verify and Access to require, before a policy is sold, a zero-knowledge proof of age >= 18 and of an allowed jurisdiction, with the verification request anchored on chain. The server would store only the proof outcome, never the attributes. The SDK exports `IdStatementBuilder` and `verifyPresentation` for this.

## Planned: per-owner identity proof
The forecaster leaderboard groups by `ownerRef`. In production `ownerRef` is the on-chain owner account from the registry check (`on_chain.owner_account`). Whether two agents provably share a verified identity (not just an account) is something to confirm with the registry team.

## Settlement
Payout/refund decisions are recorded with `executed:false`. Execution is a PLT transfer from the underwriter account, optionally sponsored. Protocol-Level Locks would later hold premiums in protocol escrow.
