# Aura Backend

API server for the Aura neobank — handles card issuing, lending orchestration, cashback minting, and portfolio management.

## Stack

- **Runtime**: Bun
- **Framework**: Hono
- **Database**: PostgreSQL (Drizzle ORM)
- **Blockchain**: viem (Ink Sepolia)
- **Card issuing**: Bridge API (sandbox)
- **Lending**: Euler v2 (EVC + EVault)
- **Auth**: JWT (jose)

## Quick Start

```bash
cp .env.example .env    # fill in secrets
bun install
bun run db:push         # apply schema
bun run dev             # → http://localhost:3000
```

## Key Files

| File | What it does |
|------|-------------|
| `src/services/payment.ts` | Borrow-to-spend flow — borrows USDC from Euler on card tap |
| `src/services/cashback.ts` | Mints fractional stock tokens and deposits into Euler vault |
| `src/lib/euler.ts` | Euler v2 interaction — borrow, deposit, health checks |
| `src/lib/bridge.ts` | Bridge API client — card issuing, KYC, webhooks |
| `src/lib/wallet.ts` | Backend-managed wallets with AES-256-GCM encryption |
| `src/routes/demo.ts` | Demo setup endpoint — creates user with funded portfolio |
| `src/lib/xperx.ts` | xPerx integration — user sync, holdings sync, perk catalog |
| `deployments.json` | All deployed contract addresses (source of truth) |

## API Endpoints

| Method | Path | Description |
|--------|------|-------------|
| POST | `/api/auth/register` | Create account + wallet |
| POST | `/api/auth/login` | JWT login |
| GET | `/api/portfolio` | Holdings, balances, collateral |
| GET | `/api/transactions` | Transaction history |
| POST | `/api/card/create` | Issue Bridge virtual card |
| GET | `/api/perks` | Perk catalog (proxied from xPerx) |
| POST | `/api/demo/setup` | One-click demo portfolio |
| POST | `/api/webhooks/bridge` | Bridge payment webhooks |

## Environment Variables

See [`.env.example`](./.env.example) for the full list. Key vars:

- `DATABASE_URL` — Postgres connection
- `OPERATOR_PRIVATE_KEY` — Funded wallet for on-chain transactions
- `XPERX_BASE_URL` — xPerx backend URL (default: `http://localhost:3001`)
- `XPERX_CLIENT_API_KEY` — Client key from xPerx seed
- `DEPLOYMENTS_PATH` — Path to `deployments.json`

## Checkout Pages

`public/checkout.html` and `public/netflix-checkout.html` are simulated merchant checkout pages (Amazon, Netflix) used in the demo. They trigger real on-chain borrow + cashback flows through the backend.

## Scripts

| Command | Description |
|---------|-------------|
| `bun run dev` | Start with hot reload |
| `bun run start` | Production start |
| `bun run db:push` | Push schema to database |
| `bun run db:studio` | Open Drizzle Studio |
| `bun run test` | Run tests |
