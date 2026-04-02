# Aura

**A neobank where every card swipe borrows against your stock portfolio, earns you fractional stock in the brand you bought from, and unlocks real shareholder perks. Your balance goes up every time you pay.**

<p align="center">
  <img src="assets/home-screen.png" width="300" alt="Home Screen" />
  <img src="assets/wealth-screen.png" width="300" alt="Wealth Screen" />
</p>

---

## The Problem

Your brokerage and your bank account are two separate worlds. To spend your stock wealth, you sell — triggering taxes, losing upside, and starting over. Meanwhile, credit cards charge 20%+ APR on money that isn't even yours.

## The Insight

What if your portfolio *was* your bank account? Every card tap borrows against your stocks at 4% (not 20%). Every purchase earns fractional stock in the brand you bought from — buy at Amazon, get xAMZN. Your collateral grows with every swipe. Hold enough stock, and brands unlock real shareholder perks: free Netflix Premium, shareholder pricing at Berkshire stores. Spending money makes you richer.

---

## Architecture

```
┌──────────────────────────────────────────────────────────────────────┐
│                         Aura Mobile App                              │
│              Home · Portfolio · Card · Perks · Wealth                 │
└──────────────────┬───────────────────────────────────────────────────┘
                   │
                   ▼
┌──────────────────────────────┐     ┌────────────────────────────────┐
│       Aura Backend           │────▶│        xPerx Backend           │
│  Hono · Postgres · WebSocket │     │  Elysia · Postgres · Redis    │
│                              │     │                                │
│  • Card issuing (Bridge)     │     │  • Perk catalog & eligibility  │
│  • Borrow-to-spend (Euler)   │     │  • EAS attestation engine      │
│  • Cashback minting          │     │  • Transfer watcher            │
│  • Portfolio sync             │     │  • Webhook delivery            │
│  • EIP-7702 wallet delegation│     │  • Partner SDK                 │
└──────────┬──────────┬────────┘     └──────────┬─────────────────────┘
           │          │                         │
           ▼          ▼                         ▼
┌─────────────┐ ┌──────────┐          ┌─────────────────┐
│  Euler v2   │ │  Bridge  │          │  EAS (OP Stack) │
│  Ink Sepolia│ │  Sandbox │          │  Ink Sepolia    │
│             │ │          │          │                 │
│  7 stock    │ │  Card    │          │  Attestations   │
│  vaults +   │ │  issuing │          │  for perk       │
│  USDC vault │ │  & KYC   │          │  eligibility    │
└─────────────┘ └──────────┘          └─────────────────┘
```

### Three flows that make it work

**1. Card payment → borrow → settlement**
User taps card → Aura backend borrows USDC from Euler against deposited stock collateral → Bridge settles the payment → debt accrues at 4% APY (vs 20%+ credit card APR)

**2. Cashback → mint → deposit → collateral grows**
Purchase at Amazon → backend mints fractional xAMZN → deposits into Euler vault as new collateral → borrowing capacity increases → balance goes up

**3. Perk check → threshold crossed → unlock**
xPerx monitors on-chain balances → user crosses 10 xTSLA shares → EAS attestation created → Netflix activates free Premium subscription → if balance drops, attestation is revoked

---

## How It Works

### Borrow-to-Spend
Your stocks are your bank account. Every card tap borrows stablecoins against your portfolio through Euler v2 lending vaults. You never sell. Your positions stay open, dividends keep accruing, and you maintain full upside exposure. Borrowing costs are 4% APY — a fraction of credit card rates.

### Stock Cashback
Every purchase earns fractional stock in the brand you bought from. Buy coffee at Amazon, get xAMZN deposited directly into your Euler vault. Your portfolio grows with every swipe. Since cashback becomes collateral, each purchase actually increases your future spending power.

### xPerks
Hold enough stock, unlock real shareholder benefits. 10 Tesla shares = free Full Self-Driving. 50 Apple shares = Spotify Family Plan. Perks are verified on-chain through EAS attestations, automatically activated when you cross the threshold, and instantly revoked if your balance drops. Anti-gaming includes 7-day holding periods, live balance verification, and vault-aware eligibility checks.

---

## Tech Stack

| Layer | Tech | Purpose |
|-------|------|---------|
| Mobile app | React Native (Expo) | Home, portfolio, card, perks screens |
| Aura backend | Bun, Hono, Drizzle ORM, Postgres | Card issuing, lending orchestration, cashback |
| xPerx backend | Bun, Elysia, Drizzle ORM, Postgres, Redis | Perk verification, attestation engine, webhooks |
| Lending | Euler v2 (EVC + EVault) | Collateralized borrowing, vault management |
| Card issuing | Bridge API | Virtual/physical card issuing, KYC, settlement |
| Wallets | EIP-7702, viem | Backend-managed wallets with delegated execution |
| Attestations | EAS (OP Stack predeploy) | On-chain perk eligibility proofs |
| Oracles | Chainlink interface (MockChainlinkFeed) | Stock price feeds for collateral valuation |
| Chain | Ink Sepolia (Kraken OP Stack L2) | All on-chain activity |

---

## Repo Structure

```
├── aura/
│   ├── backend/           Hono API — Bridge card issuing, Euler lending, cashback engine
│   ├── mobile/            React Native app — portfolio, card, perks, wealth screens
│   └── onchain/           Foundry project — Euler v2 deployment, mock tokens & oracles
│
├── xperx/
│   ├── packages/
│   │   ├── backend/       Elysia API — perk catalog, attestation engine, transfer watcher
│   │   ├── blockchain/    Solidity — XPerxResolver, XPerxVerifier, EAS schema
│   │   ├── berkshire-demo/ React merchant checkout — partner integration reference
│   │   ├── partner-demo/  CLI partner demo
│   │   ├── castar-sdk/    Client SDK for verification sessions
│   │   └── xperx-partner-sdk/  Webhook verification & entitlement SDK
│   └── docs/              Security model, audit notes, deployment guides
│
├── run-all.sh             One-command orchestration for the full stack
├── RUNBOOK.md             Complete deployment & integration guide
└── cold-start.md          Quick-start from scratch
```

---

## Getting Started

### Prerequisites

- [Bun](https://bun.sh) + Node.js
- [Foundry](https://book.getfoundry.sh) (forge, cast)
- PostgreSQL
- Docker (optional, for managed Postgres/Redis)

### Quick Start (all services)

```bash
git clone <repo-url> && cd aura

# Cold start: resets DBs, seeds demo data, starts everything
./run-all.sh --cold-start

# Normal start (DBs already set up)
./run-all.sh
```

This starts: Aura backend (`:3000`), xPerx backend (`:3001`), partner demo (`:4000`), Berkshire demo (`:4100`/`:5173`).

### Run services individually

**Aura backend:**
```bash
cd aura/backend
cp .env.example .env   # fill in secrets
bun install
bun run db:push
bun run dev            # → http://localhost:3000
```

**xPerx backend:**
```bash
cd xperx
cp packages/backend/.env.example packages/backend/.env
bun install
bun run dev:setup      # migrate + seed
bun run dev:backend    # → http://localhost:3001
```

**Mobile app:**
```bash
cd aura/mobile
npm install
npm run ios            # or: expo start
```

**Smart contracts:**
```bash
cd aura/onchain
cp .env.example .env
forge build && forge test -vv
```

See [`RUNBOOK.md`](./RUNBOOK.md) for the full deployment guide with environment variables, service dependencies, and verification checklists.

---

## Team

| Name | GitHub |
|------|--------|
| Hubert | [@huberacht](https://github.com/huberacht) |
| Franek | [@0xfraan](https://github.com/0xfraan) |
| Antoni | [@antooni](https://github.com/antooni) |
| Janusz | [@Gradonsky](https://github.com/Gradonsky) |
| Miszke | [@michalsidzej](https://github.com/michalsidzej) |

---

*Built at the xStocks Hackathon in Cannes, April 2026.*
