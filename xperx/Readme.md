# xPerx

Shareholder perks verification engine — trustless, on-chain proof of stock ownership that unlocks real-world benefits for token holders.

xPerx monitors wallet balances, creates EAS attestations when holding thresholds are met, and automatically revokes them when balances drop. Partners integrate via webhooks and a verification SDK.

## Architecture

```
Partner (Netflix, Berkshire)
    │
    ▼
xPerx Backend (Elysia)
    ├── Perk catalog & eligibility engine
    ├── Claim orchestration (7-step flow)
    ├── Transfer watcher (real-time revocation)
    ├── Webhook delivery (HMAC-signed, retry with backoff)
    └── Partner + Client APIs
    │
    ▼
EAS (OP Stack predeploy on Ink)
    ├── XPerxResolver — validates balance at attestation time
    └── XPerxVerifier — live balance verification on demand
```

## Deployed Contracts — Ink Sepolia (Chain ID: 763373)

| Contract | Address |
|----------|---------|
| XPerxResolver | `0xfaf1e7512Bffb1454EE8E30529E2044e09F0DAA1` |
| XPerxVerifier | `0x185dd895d5B947b7ab69F6Abe3b603C89Ab88F2B` |
| EAS Schema UID | `0xe30e6534812980939201c1646ccd56fa0b8e52a4a645dfde99248b78fdcec2cf` |
| EAS (OP Stack predeploy) | `0x4200000000000000000000000000000000000021` |

## Packages

| Package | Description |
|---------|-------------|
| [`packages/backend`](./packages/backend) | Elysia API — perk management, attestation engine, transfer watcher |
| [`packages/blockchain`](./packages/blockchain) | Solidity contracts — XPerxResolver, XPerxVerifier |
| [`packages/berkshire-demo`](./packages/berkshire-demo) | React merchant checkout — reference partner integration |
| [`packages/partner-demo`](./packages/partner-demo) | CLI partner demo |
| [`packages/castar-sdk`](./packages/castar-sdk) | Client SDK for verification sessions |
| [`packages/xperx-partner-sdk`](./packages/xperx-partner-sdk) | Partner SDK — webhook verification, entitlement management |

## Quick Start

```bash
bun install

# With Docker (Postgres + Redis)
bun run dev:setup       # migrate + seed
bun run dev:backend     # → http://localhost:3001

# Or manually
cp packages/backend/.env.example packages/backend/.env
cd packages/backend
bun run db:migrate
bun run db:seed
bun run dev
```

See [`packages/backend/README.md`](./packages/backend/README.md) for full API documentation.
