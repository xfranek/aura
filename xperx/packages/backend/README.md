# xPerx Backend

Backend service for xStock-based shareholder perks — claims, verification, and partner integration.

## Stack

- **Runtime**: Bun
- **Framework**: Elysia
- **Language**: TypeScript (strict)
- **Database**: PostgreSQL + Drizzle ORM
- **Cache**: Redis
- **Blockchain**: viem (INK L2)
- **Auth**: SIWE + JWT (jose)

## Quick Start

```bash
# Start Postgres + Redis
docker compose up -d

# Install dependencies
bun install

# Copy env and configure
cp .env.example .env

# Run migrations
bun run db:migrate

# Seed demo data
bun run db:seed

# Start server
bun run dev
```

Server runs at `http://localhost:3000`. Swagger docs at `http://localhost:3000/swagger`.

## Shared xStock Config

xPerx reads xStock token and vault addresses from the shared Aura deployment file at [`aura/backend/deployments.json`](../../aura/backend/deployments.json).

- Default path: `../../../aura/backend/deployments.json` from the `xperx/packages/backend` package root
- Override with `CASTAR_DEPLOYMENTS_PATH=/absolute/or/relative/path/to/deployments.json`
- The watcher, token registry, and demo seed all use this same source of truth

## API Endpoints

### Auth
- `GET  /v1/auth/nonce` — Get SIWE nonce
- `POST /v1/auth/siwe` — Sign-In with Ethereum
- `POST /v1/auth/partner` — Partner API key auth

### Perks
- `GET  /v1/perks` — List available perks
- `GET  /v1/perks/eligible` — Check eligibility with live balance
- `POST /v1/perks/claim` — Claim perk (creates EAS attestation)
- `GET  /v1/perks/claims` — List user's claims

### Verification
- `GET  /v1/verify/:attestationUID` — Verify with live balance check
- `POST /v1/verify/sessions` — Create QR verification session
- `GET  /v1/verify/sessions/:id` — Poll session result
- `POST /v1/verify/sessions/:id/confirm` — User confirms session

### Partners
- `POST /v1/partners/register` — Self-registration
- `POST /v1/partners/perks` — Create a perk
- `POST /v1/partners/webhooks` — Register webhook

### Internal
- `POST /v1/internal/transfers` — Receive SQD pipe events

## Architecture

```
Elysia API → Services → Drizzle (Postgres) + Redis + viem (INK L2)
```

Key services:
- **BalanceService** — On-chain balance reads with Redis cache (30s/5min TTL)
- **EASService** — Create/revoke/verify attestations via pure viem
- **ClaimService** — 7-step claim flow with anti-gaming guards
- **InvalidationService** — Auto-revoke on balance drop, reactivation cascade
- **WebhookService** — HMAC-SHA256 signed delivery with exponential backoff

## Partner DX

Layer 3 is designed around one clean contract for partners:

- `GET /v1/verify/:attestationUID` for live, on-demand access checks
- Versioned perk lifecycle webhooks for push-based invalidation
- A small framework-agnostic SDK in [`packages/xperx-partner-sdk`](../xperx-partner-sdk)

### Webhook contract

Every partner webhook is:

- Versioned with `apiVersion: "2026-04-01"`
- Signed with `X-XPerx-Signature: t=<unix>,v1=<hmac>`
- Replay-protected by signing `timestamp.rawBody`
- Tagged with `X-XPerx-Webhook-Id` and `X-XPerx-Webhook-Version`

Supported event types:

- `perk.activated`
- `perk.revoked`
- `perk.reactivated`

### SDK flow

```ts
import { XPerxPartnerClient } from "./src/sdk/partner";

const xperx = new XPerxPartnerClient({
  apiKey: process.env.XPERX_SECRET_KEY!,
  webhookSecret: process.env.XPERX_WEBHOOK_SECRET!,
  baseUrl: "http://localhost:3000/v1",
});

const verification = await xperx.verifyPerk(attestationUid);

const event = await xperx.constructWebhookEvent({
  rawBody,
  headers: request.headers,
});

const nextState = xperx.applyWebhookEvent(currentState, event);
```

This gives partners a simple model:

- Verify on access
- Subscribe to lifecycle webhooks
- Apply webhook events to their local entitlement record
- Let xPerx handle invalidation semantics

## Transfer Watcher

Run the standalone watcher for real-time transfer monitoring:

```bash
bun run watcher
```

Or enable in-process: set `ENABLE_WATCHER=true` in `.env`.

## Scripts

| Command | Description |
|---------|-------------|
| `bun run dev` | Start with hot reload |
| `bun run start` | Production start |
| `bun run db:generate` | Generate migrations |
| `bun run db:migrate` | Apply migrations |
| `bun run db:seed` | Seed demo data |
| `bun run watcher` | Start transfer watcher |
| `bun run typecheck` | TypeScript check |
| `bun test` | Run tests |
