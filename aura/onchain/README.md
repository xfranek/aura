# Aura On-Chain Layer

Lending infrastructure for a neobank where your stock portfolio is your bank account. Built on [Euler v2](https://github.com/euler-xyz/euler-vault-kit) and deployed to [Ink Sepolia](https://docs.inkonchain.com) (Kraken's OP Stack L2).

**No custom lending logic.** The entire on-chain layer is Euler v2 deployed from source, configured for our use case. We wrote three small contracts for testnet scaffolding: a mock ERC20, a mock Chainlink price feed, and a mock price oracle. Everything else is production Euler.

## Architecture

```
User's wallet
    │
    ▼
┌─────────────────────────────────────────────────────────┐
│  Ethereum Vault Connector (EVC)                         │
│  Tracks collateral, controllers, deferred status checks │
└──────────┬──────────────────────────────┬───────────────┘
           │                              │
    ┌──────▼──────┐            ┌──────────▼──────────┐
    │  USDC Vault  │            │  Stock Vaults (x7)  │
    │  (liability)  │            │  (collateral-only)   │
    │  4% APY IRM  │◄──LTV───► │  NVDA AAPL TSLA ...  │
    └──────┬──────┘            └──────────┬──────────┘
           │                              │
    ┌──────▼──────────────────────────────▼──────┐
    │             EulerRouter                     │
    │   resolvedVaults: share → underlying        │
    │   per-pair routing to ChainlinkOracle       │
    └──────────────────┬──────────────────────────┘
                       │
    ┌──────────────────▼──────────────────────────┐
    │  ChainlinkOracle adapters (Euler's real     │
    │  adapter, not ours) → MockChainlinkFeeds    │
    │  AggregatorV3Interface, 8 decimal prices    │
    └─────────────────────────────────────────────┘
```

### How it works

1. **Deposit.** User deposits stock tokens into Euler vaults. Each vault is an ERC-4626 credit vault that holds a single asset.

2. **Borrow.** When the user taps their card, the backend borrows USDC from Euler against the deposited stock collateral. Euler's risk manager checks collateral value (via Chainlink-priced oracles) against per-asset LTVs before allowing the borrow.

3. **Cashback.** After each purchase, the backend mints fractional stock tokens matching the merchant brand and deposits them back into Euler as additional collateral. Funded by card interchange revenue.

4. **Interest.** Borrowers pay 4% APY on outstanding USDC debt. This yield accrues to USDC depositors, creating a real incentive for liquidity providers.

### Oracle pipeline

Prices flow through three layers, all from Euler's oracle infrastructure:

```
MockChainlinkFeed (AggregatorV3Interface, admin-settable, 8 decimals)
        │
        ▼
ChainlinkOracle (euler-price-oracle/adapter/chainlink — Euler's real adapter)
        │  handles decimal scaling: base(18) × feed(8) → quote(6)
        ▼
EulerRouter (euler-price-oracle — Euler's real router)
        │  resolves vault shares → underlying via convertToAssets()
        │  then routes to the correct ChainlinkOracle per token pair
        ▼
EVault RiskManager (reads getQuote / getQuotes for health checks)
```

The `MockChainlinkFeed` contracts implement the same `AggregatorV3Interface` that real Chainlink feeds use. In production, these are replaced by [Chainlink Data Streams](https://docs.chain.link/data-streams), which already support US equities (NVDA, AAPL, TSLA, AMZN) on Ink mainnet.

## Deployed Contracts (Ink Sepolia)

**Chain ID:** 763373 | **Explorer:** [explorer-sepolia.inkonchain.com](https://explorer-sepolia.inkonchain.com)

### Infrastructure

| Contract | Address | Source |
|----------|---------|--------|
| EVC | `0xdF61371ACc7DF1e67cbB8c58164620dC44c9FB38` | [euler-xyz/ethereum-vault-connector](https://github.com/euler-xyz/ethereum-vault-connector) |
| EulerRouter | `0x384C4f878c72Ed83425a34C1c4BfDd3186F19AfC` | [euler-xyz/euler-price-oracle](https://github.com/euler-xyz/euler-price-oracle) |
| IRM (4% APY) | `0x976d28396751C501701764B27A6A712154581EB7` | [euler-xyz/euler-vault-kit](https://github.com/euler-xyz/euler-vault-kit) `IRMLinearKink` |
| Factory | `0xD89a76024bcf1F3C78d24a98F8581a08bDe92843` | euler-vault-kit `GenericFactory` |
| USDC Token | `0x2323BB22F832ED2fcEBd2aD9b622c7B6CE49D190` | MockERC20 (6 decimals) |
| USDC Vault | `0xBAA22A8b6efB86573c9A36F00feE3f7fe8D96457` | euler-vault-kit `EVault` |

### Stock Markets

| Token | Token Address | Vault Address | Chainlink Feed | Price | Borrow LTV | Liq. LTV |
|-------|--------------|---------------|----------------|-------|-----------|----------|
| NVDA | `0x880A...3362` | `0xc604...4717` | `0x3802...3922` | $135 | 75% | 80% |
| AAPL | `0x11F7...f1c4` | `0x9582...9fa8` | `0x7d7C...B64` | $195 | 80% | 85% |
| TSLA | `0x882B...c85` | `0x363e...217e` | `0x63C8...8c88` | $255 | 60% | 70% |
| AMZN | `0xBb7f...4168` | `0x3215...8bf6` | `0xf3C7...7c0d` | $187 | 75% | 80% |
| KO | `0xEC2b...DdE` | `0xDADe...Ee07` | `0x454c...4A16A` | $62 | 70% | 75% |
| NFLX | `0xCdD1...279` | `0x573...1FC1Bb` | `0xB505...e568` | $680 | 65% | 72% |
| SPOT | `0x588d...04dD` | `0xa482...EEaa` | `0x3ba7...59d` | $320 | 55% | 65% |

Full addresses in [`deployments.json`](./deployments.json).

## What's real vs. mock

| Component | This deployment | Production replacement |
|-----------|----------------|----------------------|
| Lending protocol | **Euler v2** (real, from source) | Same |
| Vault architecture | **EVault + EVC** (real) | Same |
| Oracle router | **EulerRouter** (real) | Same |
| Oracle adapter | **ChainlinkOracle** (Euler's real adapter) | Same |
| Price feeds | MockChainlinkFeed (AggregatorV3) | Chainlink Data Streams (live on Ink for US equities) |
| Interest rate model | **IRMLinearKink** (real, flat 4%) | Same, or utilization-curve model |
| Tokens | MockERC20 (admin-mintable) | Regulated security tokens (e.g., Securitize, Backed) |
| USDC | MockERC20 | Circle USDC (native on Ink via CCIP) |

The mock components are thin wrappers around real interfaces. Swapping `MockChainlinkFeed` for a real Chainlink Data Streams adapter is a config change on the `EulerRouter` — no vault redeployment needed, because the oracle address is immutable per vault but the router's internal routing is governor-configurable.

## Development

### Prerequisites

- [Foundry](https://book.getfoundry.sh/getting-started/installation) (forge, cast)
- Ink Sepolia ETH ([bridge from Sepolia](https://bridge.inkonchain.com))

### Build & test

```bash
forge build
forge test -vv
```

Tests cover the full demo flow: starting portfolio, borrow-to-spend with cashback, perk threshold crossing, Chainlink price updates, and 4% APY interest accrual verification.

### Deploy

```bash
cp .env.example .env
# Fill in PRIVATE_KEY with a funded Ink Sepolia wallet

source .env
forge script script/Deploy.s.sol:Deploy \
  --rpc-url $INK_RPC \
  --broadcast \
  --slow \
  -vvvv
```

Outputs `deployments.json` with every address the backend needs.

### Verify a live deployment

```bash
# Check demo user's TSLA balance (should be 8 shares)
cast call 0x363e2d6FaB100F2d4b25df0a5C65c34f6b00217e \
  "balanceOf(address)(uint256)" \
  0x6a64BA1dc61EA2F9E11897c493435c795c9a626F \
  --rpc-url https://rpc-gel-sepolia.inkonchain.com

# Check interest rate (should be ~1.243e18 = 4% APY)
cast call 0xBAA22A8b6efB86573c9A36F00feE3f7fe8D96457 \
  "interestRate()(uint256)" \
  --rpc-url https://rpc-gel-sepolia.inkonchain.com

# Check NVDA Chainlink feed (should return $135.00 in 8 decimals)
cast call 0x3802c09A82098FE4e1876B6715e487cF1b5d3AeC \
  "latestRoundData()(uint80,int256,uint256,uint256,uint80)" \
  --rpc-url https://rpc-gel-sepolia.inkonchain.com
```

## File structure

```
onchain/
├── src/
│   ├── MockERC20.sol           # Mintable ERC20 — replaced by real tokens in production
│   ├── MockChainlinkFeed.sol   # AggregatorV3Interface — replaced by Chainlink Data Streams
│   └── MockPriceOracle.sol     # Simple quote oracle — unused in current deployment (kept for reference)
├── script/
│   └── Deploy.s.sol            # Single-script deployment of entire stack
├── test/
│   └── DemoFlow.t.sol          # Full demo flow: portfolio, borrow, cashback, perks, interest
├── lib/
│   ├── euler-vault-kit/        # Euler v2 vault infrastructure
│   ├── ethereum-vault-connector/ # EVC — cross-vault coordination
│   ├── euler-price-oracle/     # Oracle router + Chainlink adapter
│   └── forge-std/
├── deployments.json            # Generated — every address the backend needs
├── DEMO_FLOW.md                # Cast cheatsheet — each command = one backend API call
├── foundry.toml
└── .env.example
```

## Key design decisions

**Why Euler v2 and not a custom lending contract?**
Euler v2 is a modular lending protocol — vaults, oracles, interest rates, and risk parameters are all pluggable. Instead of reimplementing lending mechanics (and the audit surface that comes with it), we deploy Euler's battle-tested contracts and configure them for our use case. The EVC's deferred status checks mean our backend can batch borrow + deposit in a single transaction without intermediate health check failures.

**Why Chainlink interface even though feeds don't exist on Ink yet?**
Chainlink Data Streams already support US equities on Ink mainnet. The `AggregatorV3Interface` is the standard consumption pattern. Our mock feeds implement the exact same interface, so the swap is a single `EulerRouter.govSetConfig` call per asset pair — no redeployment.

**Why 4% APY flat rate instead of a utilization curve?**
For a consumer card product, predictable borrowing costs matter more than capital efficiency. 4% is competitive with margin lending (Interactive Brokers charges 5.8%+) and dramatically better than credit card APRs (20%+). A flat rate via `IRMLinearKink(baseRate=4%, slopes=0)` ensures the rate never surprises users regardless of pool utilization.

**Why EulerRouter with resolvedVaults?**
The Euler risk manager queries `getQuote(vaultShareBalance, vaultAddress, unitOfAccount)` — it passes the vault address, not the underlying token. The `EulerRouter` handles the `vault shares → convertToAssets() → underlying token → Chainlink price` pipeline automatically. This is the canonical Euler oracle pattern, not a workaround.
