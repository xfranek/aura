# Monorepo Runbook: Castar + xPerx (full deployment + local integration)

Scope:
- Castar backend (wallet/card flow, payments, portfolio, bridge hooks)
- xPerx backend (client sync, perk catalog/progress, attestation/revocation engine)
- xPerx onchain contracts (Resolver + Verifier)
- Mobile app (`Perks` tab) + partner demos

Date and chain this runbook is aligned to: `2026-04-02`, Ink Sepolia `763373`.

## Deployed Addresses Used In This Repo

- `xPerx` Resolver: `0xfaf1e7512Bffb1454EE8E30529E2044e09F0DAA1`
- `xPerx` Verifier: `0x185dd895d5B947b7ab69F6Abe3b603C89Ab88F2B`
- `xPerx` Schema UID: `0xe30e6534812980939201c1646ccd56fa0b8e52a4a645dfde99248b78fdcec2cf`
- Deployment tx (xPerx contracts): `0x777e96be281652c1bce3af8392b9df53076e9ac7d7b4744201ed87ae38f63028`
- `MockXStock` (legacy xPerx local token): `0x633DAaE421e30E0Bf1131bDa24d7B6AAdabcf35E`
- Deployed onchain xStocks from shared Castar deployments (`aura/backend/deployments.json`):
  - `xTSLA` token: `0x882B36c9ED6CD19d6Da90e1B7667F14099d69c85`
  - `xAPPL` token: `0x11F78FbD483d6C7286A21790520f127dC569f1c4`
  - `xTSLA` vault: `0x363e2d6FaB100F2d4b25df0a5C65c34f6b00217e`
  - `xAPPL` vault: `0x95829D716E29dbbD422058186756B23562B59fa8`

Use `cat aura/backend/deployments.json` whenever you need to validate all shared onchain addresses.

## Ports & Service Map

- Castar backend: `3000`
- xPerx backend: `3001` (recommended)
- Partner demo: `4000`
- Berkshire demo: `4100`
- Onchain RPC (INK Sepolia): `https://rpc-gel-sepolia.inkonchain.com`
- Local xPerx Anvil demos can still use `127.0.0.1:8545` if required.

## Prerequisites

- `bun` + `node` + `git`
- `foundry` (`forge`, `cast`, `anvil`)
- `postgresql`
- `docker` + `docker compose` (for xPerx stack convenience)

## 1) Onchain xPerx contracts (already deployed, repeatable if needed)

### 1.1 Deploy from `xperx/packages/blockchain`

```bash
cd ./xperx/packages/blockchain
cp .env.example .env
```

Fill `.env`:
- `PRIVATE_KEY` = funded key with tx rights
- `RPC_URL`
- `EAS_ADDRESS`
- `SCHEMA_REGISTRY_ADDRESS`

Then:

```bash
forge build
forge script script/Deploy.s.sol:DeployScript --rpc-url $RPC_URL --private-key $PRIVATE_KEY --broadcast
```

Expected outputs:
- `.env.deploy` file
- `Resolver`, `Verifier`, `MockXStock` and schema config for the chosen network

### 1.2 Persist deployed addresses in root run context

- Use these in `xperx/packages/blockchain/README.md` and in xPerx backend env (`LOCAL_*` fields).
- Current values are already committed and documented in this repo.

## 2) Castar onchain deployments (source of xStock config)

This repo already expects token/vault addresses from:

- `aura/backend/deployments.json`

That file is the source-of-truth for xPerx token config in:

- `aura/backend/deployments` (for portfolio math and wallet snapshots)
- `xperx/packages/backend/src/config/castar-deployments.ts` (shared loader)

If you redeploy the Castar layer, overwrite this file before restarting services.

## 3) Configure and run Aura backend (`/aura/backend`)

```bash
cd ./aura/backend
cp .env.example .env
bun install
```

Minimal required env in `aura/backend/.env` (was `backend/.env`):

- `INK_RPC_URL=https://rpc-gel-sepolia.inkonchain.com`
- `CHAIN_ID=763373`
- `OPERATOR_PRIVATE_KEY=0x...` (must exist and be funded for any real tx mint/deploy operations)
- `DATABASE_URL=postgres://<user>:<pass>@127.0.0.1:5432/bridge`
- `JOSE_SECRET=<strong-secret>`
- `XPERX_BASE_URL=http://127.0.0.1:3001`
- `XPERX_CLIENT_API_KEY=<ck_live_... from xPerx seed>`
- `XPERX_CHAIN_ID=763373`
- `DEPLOYMENTS_PATH=./deployments.json`
- `SOLANA...` only if you test bridge-card paths

Notes:
- `/api/auth/register` enqueues xPerx sync jobs for every new user.
- `aura/backend/src/lib/xperx.ts` calls:
  - `POST /v1/client/users/sync`
  - `POST /v1/client/holdings/sync`
  - `GET /v1/client/perks/catalog`
  - `GET /v1/client/perks/progress`
- Perk endpoint moved to proxying xPerx: `GET /api/perks`.

Run:

```bash
bun run db:push
bun run dev
```

Health check:

```bash
curl -s http://127.0.0.1:3000/health
```

## 4) Configure and run xPerx backend (`xperx/packages/backend`)

```bash
cd ./xperx
cp packages/backend/.env.example packages/backend/.env
cp .env.docker.example .env.docker
bun install
```

Critical env in `xperx/packages/backend/.env`:

- `APP_PORT=3001` (or `3000` only if Castar is offline in that process)
- `DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/xperx`
- `REDIS_URL=redis://127.0.0.1:6379`
- `CHAIN_ID=763373`
- `RPC_URL=https://rpc-gel-sepolia.inkonchain.com`
- `ATTESTATION_SIGNER_PRIVATE_KEY=<private key>`
- `JWT_SECRET=<secret>`
- `BACKEND_WEBHOOK_SECRET=<shared webhook secret>`
- `LOCAL_SCHEMA_UID` + `LOCAL_RESOLVER_ADDRESS` + `LOCAL_VERIFIER_ADDRESS` (from deployed xPerx)
- `CASTAR_DEPLOYMENTS_PATH=./aura/backend/deployments.json`
- `DISABLE_EMBEDDED_WATCHER=true` if using separate watcher container/process
- `ACTIVE_CACHE_TTL_SECONDS=30`, `INACTIVE_CACHE_TTL_SECONDS=300`

Set seed keys before `db:seed`:
- `SEED_PARTNER_PK`, `SEED_PARTNER_SK`, `SEED_WEBHOOK_SECRET`
- `SEED_Aura_CLIENT_SK` (this is the client key xPerx sync uses for seeded Aura row)

Deployment commands:

```bash
cd ./xperx
bun run dev:setup
bun run dev:backend
```

or manually:

```bash
cd ./xperx/packages/backend
bun run db:migrate
bun run db:seed
bun run dev
```

Watcher:

```bash
cd ./xperx/packages/backend
bun run watcher
```

Health check:

```bash
curl -s http://127.0.0.1:3001/health
```

## 5) Seed and verify xPerx runtime credentials

After seed (or from `xperx/packages/backend/.env` secrets), capture:
- `partner` keys
- `berkshire` partner keys
- `client` secret key for Aura, e.g.:
  - `ck_live_...`

The Aura backend uses this as:
- `XPERX_CLIENT_API_KEY=<that ck_live_...>`

If you need to regenerate client onboarding key:
- set `SEED_Aura_CLIENT_SK=<new ck_live_...>` before `db:seed`

### 5.1 What `db:seed` creates right now

`bun run db:seed` is not a light demo helper. It resets and recreates the current xPerx demo state used by this monorepo.

The seed currently deletes and recreates:
- `claims`
- `client_users`
- `wallet_token_tracking`
- `webhook_logs`
- `perks`
- `clients`
- `partners`
- `wallets`
- `users`

It then creates:
- 1 client: `Aura`
- 2 partners: `Netflix`, `Nebraska Furniture Mart`
- 7 active perks on Ink Sepolia `763373`
- 1 demo test wallet with an active claim and watcher tracking row for revoke testing

This means: if you want the environment to behave exactly like the current deployed demo, `bun run db:seed` is the canonical way to recreate it.

### 5.2 Current perk catalog seeded by this repo

These are the exact perk records seeded today from `xperx/packages/backend/seed.ts`:

1. `onChainPerkId=1` `Netflix Premium Free`
   `token=xTSLA`, `minBalance=100`, `minHoldDays=7`, `perkType=continuous`, `benefitType=subscription`, `benefitValue=100%`
2. `onChainPerkId=2` `Netflix Basic 50% Off`
   `token=xTSLA`, `minBalance=10`, `minHoldDays=3`, `perkType=continuous`, `benefitType=subscription`, `benefitValue=50%`
3. `onChainPerkId=4` `Netflix Demo Instant`
   `token=xTSLA`, `minBalance=10`, `minHoldDays=0`, `perkType=continuous`, `benefitType=subscription`, `benefitValue=100%`
4. `onChainPerkId=3` `Spotify Family Plan`
   `token=xAPPL`, `minBalance=50`, `minHoldDays=7`, `perkType=continuous`, `benefitType=subscription`, `benefitValue=100%`
5. `onChainPerkId=5` `Berkshire Shareholder Pricing`
   `token=xTSLA`, `minBalance=10`, `minHoldDays=0`, `perkType=continuous`, `benefitType=discount`, `benefitValue=shareholder_pricing`
6. `onChainPerkId=6` `Shareholder Cashback Demo`
   `token=xTSLA`, `minBalance=5`, `minHoldDays=0`, `perkType=transactional`, `benefitType=cashback`, `benefitValue=10%`
7. `onChainPerkId=7` `Shareholder Cashback`
   `token=xTSLA`, `minBalance=10`, `minHoldDays=30`, `perkType=transactional`, `benefitType=cashback`, `benefitValue=10%`

All seeded xStock perks use shared token addresses from `aura/backend/deployments.json`.

For the current shared config:
- `xTSLA` perks use `eligibilitySource=wallet_plus_vault`
- `xAPPL` perks use `eligibilitySource=wallet_plus_vault`
- `balanceMethod=sharesOf`

That means effective holdings are calculated as:
- wallet token balance
- plus Euler vault underlying via `convertToAssets(vault.balanceOf(wallet))`
- with `sharesOf()` support for rebasing xStocks where configured

### 5.3 Supported perk model in the current backend

The current `perks` table supports these important fields:
- `partnerId`
- `tokenAddress`
- `tokenSymbol`
- `chain`
- `minBalance`
- `minHoldDays`
- `onChainPerkId`
- `name`
- `description`
- `benefitType`
- `benefitValue`
- `perkType`
- `eligibilitySource`
- `vaultAddress`
- `balanceMethod`
- `maxRedemptions`
- `cooldownDays`
- `isActive`

The currently supported runtime values that matter for this deployment are:
- `perkType`: `continuous`, `transactional`
- `eligibilitySource`: `wallet`, `wallet_plus_vault`
- `balanceMethod`: `balanceOf`, `sharesOf`

Behavior by type:
- `continuous`: auto-claims when `eligibleNow && holdingPeriodMet && noActiveClaim`, then revokes when balance falls below threshold
- `transactional`: never auto-claims in the `Perks` tab, only exposes `readyForCheckout=true/false`

### 5.4 How to create perks correctly

If you want the system to behave exactly like the current deployment, prefer one of these two methods:

1. Use `bun run db:seed`
   This recreates the exact working catalog, partners, client, watcher test row, and demo claim state.
2. Use the partner API `POST /partners/perks`
   This creates the DB row and also configures the on-chain source in resolver/verifier.

Important: inserting a row directly into `perks` in SQL is not enough for a fully working deployment.

Why:
- the app catalog will show the perk because it exists in Postgres
- but resolver/verifier may not know how to evaluate that perk on-chain
- attestation create/verify/revoke can then diverge from what the UI shows

The safe path is:
- create perk through seed
- or create perk through `POST /partners/perks`

The direct SQL path is only safe if you also configure on-chain source for `(tokenAddress, onChainPerkId)` with the same:
- `eligibilitySource`
- `vaultAddress`
- `balanceMethod`

### 5.5 Minimal payload for creating a new perk through API

Current partner API:
- `POST /partners/perks`

Required request fields:
- `tokenAddress`
- `tokenSymbol`
- `chain`
- `minBalance`
- `minHoldDays`
- `name`
- `benefitType`

Optional but recommended:
- `description`
- `benefitValue`
- `eligibilitySource`
- `vaultAddress`
- `balanceMethod`

For this repo's current xStock setup, new xTSLA/xAPPL perks should normally use:
- `chain=763373`
- `eligibilitySource=wallet_plus_vault`
- `balanceMethod=sharesOf`
- `vaultAddress` from `aura/backend/deployments.json`

### 5.6 Double-check before calling the deployment "same as current"

You have the current deployment shape only if all of the following are true:
- `aura/backend/deployments.json` matches the xTSLA/xAPPL token and vault addresses you want
- `xperx/packages/backend/.env` points `CASTAR_DEPLOYMENTS_PATH` to `./aura/backend/deployments.json`
- `bun run db:migrate` and `bun run db:seed` completed successfully
- xPerx backend starts on `3001`
- watcher starts successfully
- `GET /v1/client/perks/catalog?chain=763373` returns the seeded catalog
- `GET /v1/client/perks/progress?...` returns progress with `wallet_plus_vault` semantics
- transfering xTSLA away drops combined holdings and can trigger continuous perk revocation

## 6) Optional partner and Berkshire demos

```bash
cd ./xperx
cp packages/partner-demo/.env.example packages/partner-demo/.env
cp packages/berkshire-demo/.env.example packages/berkshire-demo/.env
```

Start:

```bash
bun run dev:partner-demo
# or
bun run --cwd packages/berkshire-demo dev
```

Check:

```bash
open http://127.0.0.1:4000
open http://127.0.0.1:4100
```

## 7) Start mobile (Aura app)

```bash
cd ./aura/mobile
node -v   # or bun -v
npm install # or bun install
npm run ios # or bun run ios / expo start
```

Notes:
- `aura/mobile/api.js` currently points to `http://localhost:3000` directly.
- On iOS simulator, this works as `localhost`.
- For iPhone physical device, replace in app code to local LAN IP.

## 8) Full end-to-end verification checklist

1. Start services:
   - `backend` on `3000`
   - `xperx backend` on `3001`
   - `watcher` (embedded or standalone)
   - optional demos `4000`, `4100`
   - `mobile` on simulator
2. Create user flow:
   - `Use demo setup` in app OR call `POST /api/demo/setup`.
   - confirm user has wallet and token positions.
3. Verify perk tab:
   - open `Perks`
   - it must render catalog from xPerx and show `syncStatus` + per-perk progress.
4. Confirm at least one continuous perk and one transactional perk are represented.
5. Confirm webhook service path:
   - Attestations fire `perk.activated`
   - transfer drop fires `perk.revoked`
   - partner demo inbox should show events.

## 9) Realtime revoke test (what you asked: transfer to other address)

### A) On xPerx real chain watcher path (preferred)

```bash
curl -s http://127.0.0.1:3001/v1/client/perks/progress?walletAddress=<WALLET>&chain=763373
```

Then trigger transfer from holding wallet:

```bash
cast send <TOKEN> "transfer(address,uint256)" <OTHER_ADDRESS> <AMOUNT_WEI> \
  --private-key <USER_PRIVATE_KEY> \
  --rpc-url https://rpc-gel-sepolia.inkonchain.com
```

Recommended `TOKEN` for demo path:
- `0x882B36c9ED6CD19d6Da90e1B7667F14099d69c85` (`xTSLA` in shared deployment)

Re-check progress:

```bash
curl -s http://127.0.0.1:3001/v1/client/perks/progress?walletAddress=<WALLET>&chain=763373
curl -s http://127.0.0.1:3000/api/perks -H "Authorization: Bearer <CASTAR_JWT>"
```

Expected:
- continuous perks move to `revoked`/`ready_for_activation` based on current holdings and hold windows
- webhook events sent to demo partner receivers

### B) Demo fallback fast-path (if onchain tx tools unavailable)

Use the synthetic demo holdings endpoint in Castar backend:

```bash
curl -X POST http://127.0.0.1:3000/api/demo/perks/transfer \
  -H "Content-Type: application/json" \
  -d '{"userId":"<USER_ID>","symbol":"TSLA","remainingAmount":0}'
```

This feeds xPerx progress pipeline and is useful for UI-only verification when chain writes are paused.

## 10) Why this flow works end-to-end

- Wallet registration now happens automatically in Castar `POST /api/auth/register` via outbox.
- xPerx `/v1/client/users/sync` tracks user-wallet mapping.
- Castar sends periodic snapshots to `xPerx /v1/client/holdings/sync`.
- xPerx calculates live combined balance:
  - wallet balance + vault balance
  - rebasing support via `sharesOf()` when required
- Continuous perks are auto-claimed when eligible and automatically revoked on drop.
- Transactional perks expose `readyForCheckout`, claim remains UI-state and payment-gated.
- Webhooks from xPerx are signed (`BACKEND_WEBHOOK_SECRET`) and delivered with retry/backoff.

## 11) One-command smoke checks

```bash
curl -s http://127.0.0.1:3000/health
curl -s http://127.0.0.1:3001/health
curl -s http://127.0.0.1:3001/v1/client/perks/catalog?chain=763373 -H "Authorization: Bearer <CK>"
curl -s http://127.0.0.1:3001/v1/client/perks/progress?walletAddress=<WALLET>&chain=763373 -H "Authorization: Bearer <CK>"
```

## Files to keep aligned with this runbook

- `aura/backend/deployments.json`
- `aura/backend/.env`
- `xperx/packages/backend/.env`
- `xperx/.env.docker`
- `xperx/packages/blockchain/.env`
- `xperx/packages/blockchain/README.md`
- `xperx/packages/backend/README.md`
