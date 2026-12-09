# Deploying Delay Desk (about 15 minutes)

You need: a Vercel account, a funded Concordium **testnet** account whose wallet you can export, and (free) an Upstash Redis database.

## 1. The desk account
1. In the Concordium Wallet for Web (Testnet) create an account, then *Activity -> Request CCD* for 20,000 test CCD.
2. Export the account: *Settings -> Export wallet / account keys*. You get a JSON `.export` file. **Use a throwaway testnet account; the file contains its signing key.**
3. The same account owns the three agents, signs payouts and anchors, and sponsors the buyers' fees.

## 2. Vercel project
1. *Add New -> Project*, import `robin11110000/delay-desk`. Framework preset is detected from `vercel.json` (Vite, output `dist`).
2. *Storage -> Marketplace -> Upstash Redis* (free tier), connect it to the project: this adds `KV_REST_API_URL` / `KV_REST_API_TOKEN` (also supported).
3. Environment Variables (see `.env.example`):

| Variable | Value |
|---|---|
| `DESK_WALLET_JSON` | the whole contents of the wallet export |
| `SESSION_SECRET` | 32+ random characters |
| `CRON_SECRET` | any long random string |
| `BASE_URL` | your production URL, e.g. `https://delay-desk.vercel.app` |

4. Deploy. Open `/#guide`: the **Deployment health** table shows what is still missing.

## 3. Register and badge the agents (one time)
```
npm install
cp .env.example .env     # fill DESK_WALLET_JSON (or DESK_WALLET_FILE), BASE_URL (the https URL!), SESSION_SECRET
npm run register-agents  # mints 3 CIS-8004 agent NFTs, writes web/public/agents/*.json with badges, pins their hashes
git add web/public/agents && git commit -m "Agent cards with Concordium badges" && git push   # Vercel redeploys and serves them
npm run doctor           # everything should be ok, including "agents registered and verified"
```
The card hash on chain must equal the SHA-256 of the bytes served at the card URL, which is why the cards are committed and served unchanged.

## 4. Automatic settlement
In the GitHub repo: *Settings -> Secrets and variables -> Actions*, add `APP_URL` (your Vercel URL) and `CRON_SECRET` (same value as in Vercel). The `tick` workflow then calls `/api/cron/run` every five minutes (GitHub may delay scheduled runs by a few minutes). Judges can also press **Check the aircraft now** on any policy.

## Notes
- Payments default to testnet **CCD** so any funded wallet can pay. A PLT works only if its holders are allowed; `EUDemo` has an allow list governed by someone else. To use a PLT, have one issued to you (request form in the Concordium docs), then set `PAYMENT_ASSET=PLT` and `PLT_TOKEN_ID`.
- The desk wallet must keep a CCD balance for fees and payouts; `doctor` and the health table flag low funds.
- Concurrency: the desk account has one nonce sequence, so settlements and anchors run one after another inside the cron job.
