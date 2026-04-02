# Demo Flow

Cast commands for the live demo on Ink Sepolia. Each command maps 1:1 to a backend API endpoint.

## Environment

```bash
export INK_RPC=https://rpc-gel-sepolia.inkonchain.com

# Backend signer — this wallet IS the demo user (backend-controlled)
export OPERATOR_KEY=0x...
export OPERATOR=$(cast wallet address --private-key $OPERATOR_KEY)
export DEMO_USER=$OPERATOR

# From deployments.json
export EVC=0xdF61371ACc7DF1e67cbB8c58164620dC44c9FB38
export USDC_TOKEN=0x2323BB22F832ED2fcEBd2aD9b622c7B6CE49D190
export USDC_VAULT=0xBAA22A8b6efB86573c9A36F00feE3f7fe8D96457

export NVDA_TOKEN=0x880A2139A299E336aeccc314eBD20485f7453362
export NVDA_VAULT=0xc604E41269c1e9b09EaA64c47122961F179D4717
export NVDA_FEED=0x3802c09A82098FE4e1876B6715e487cF1b5d3AeC

export AAPL_TOKEN=0x11F78FbD483d6C7286A21790520f127dC569f1c4
export AAPL_VAULT=0x95829D716E29dbbD422058186756B23562B59fa8

export TSLA_TOKEN=0x882B36c9ED6CD19d6Da90e1B7667F14099d69c85
export TSLA_VAULT=0x363e2d6FaB100F2d4b25df0a5C65c34f6b00217e
export TSLA_FEED=0x63C84FDa0Dc185CA6b248611f28d13040aBd8c88

export AMZN_TOKEN=0xBb7f666Bb3e3649160FD41c34e3c3bCAd22A4168
export AMZN_VAULT=0x3215d01fFAfD60c153c0D709c31fAC9F1bd48bf6

export KO_TOKEN=0xEC2b3650A26F97bF1A39D6E425B310A0cc9B3DdE
export KO_VAULT=0xDADe9291C52402F24A4A4C4101c5D125A2D0Ee07

export NFLX_TOKEN=0xCdD1a9EB2f839a0B20BF3c906De99f74Da1bc279
export NFLX_VAULT=0x573290f825850eBB3762998E97C9d219131FC1Bb

export SPOT_TOKEN=0x588d2f16B17D67FeC938f81eAd81022D2F5f04dD
export SPOT_VAULT=0xa482Ec0767Cf4a85F409f485F026fa1cE458EEaa
```

---

## 1. Starting portfolio

`GET /api/user/:id/portfolio`

```bash
# Debt (expect: 0)
cast call $USDC_VAULT "debtOf(address)(uint256)" $DEMO_USER --rpc-url $INK_RPC

# Collateral balances
cast call $NVDA_VAULT "balanceOf(address)(uint256)" $DEMO_USER --rpc-url $INK_RPC  # 100e18
cast call $AAPL_VAULT "balanceOf(address)(uint256)" $DEMO_USER --rpc-url $INK_RPC  # 50e18
cast call $TSLA_VAULT "balanceOf(address)(uint256)" $DEMO_USER --rpc-url $INK_RPC  # 8e18 (below 10-share perk!)
cast call $AMZN_VAULT "balanceOf(address)(uint256)" $DEMO_USER --rpc-url $INK_RPC  # 20e18
cast call $KO_VAULT   "balanceOf(address)(uint256)" $DEMO_USER --rpc-url $INK_RPC  # 30e18
cast call $NFLX_VAULT "balanceOf(address)(uint256)" $DEMO_USER --rpc-url $INK_RPC  # 3e18
cast call $SPOT_VAULT "balanceOf(address)(uint256)" $DEMO_USER --rpc-url $INK_RPC  # 2e18

# Borrow capacity (collateralValue, liabilityValue) in USDC 6-decimal
cast call $USDC_VAULT "accountLiquidity(address,bool)(uint256,uint256)" $DEMO_USER false --rpc-url $INK_RPC
# expect: ~24934000000, 0  ($24,934 borrowable)

# Interest rate (4% APY = 1.243e18 in Euler SPY format)
cast call $USDC_VAULT "interestRate()(uint256)" --rpc-url $INK_RPC
```

| Token | Shares | Price | Value | Borrow LTV | Weighted |
|-------|--------|-------|-------|-----------|----------|
| NVDA | 100 | $135 | $13,500 | 75% | $10,125 |
| AAPL | 50 | $195 | $9,750 | 80% | $7,800 |
| TSLA | 8 | $255 | $2,040 | 60% | $1,224 |
| AMZN | 20 | $187 | $3,740 | 75% | $2,805 |
| KO | 30 | $62 | $1,860 | 70% | $1,302 |
| NFLX | 3 | $680 | $2,040 | 65% | $1,326 |
| SPOT | 2 | $320 | $640 | 55% | $352 |
| **Total** | | | **$33,570** | | **$24,934** |

---

## 2. Process a $50 Amazon payment

`POST /api/payment/process` (triggered by Bridge card webhook)

```bash
# Step 1: Borrow 50 USDC — routed through EVC for deferred status checks
cast send $EVC "call(address,address,uint256,bytes)" \
  $USDC_VAULT $DEMO_USER 0 \
  $(cast calldata "borrow(uint256,address)" 50000000 $OPERATOR) \
  --private-key $OPERATOR_KEY --rpc-url $INK_RPC

# Step 2: Verify USDC in operator wallet (ready for Bridge settlement)
cast call $USDC_TOKEN "balanceOf(address)(uint256)" $OPERATOR --rpc-url $INK_RPC
# 50000000 (50 USDC)

# Step 3: Mint 0.01 AMZN cashback (interchange-funded)
cast send $AMZN_TOKEN "mint(address,uint256)" $DEMO_USER 10000000000000000 \
  --private-key $OPERATOR_KEY --rpc-url $INK_RPC

# Step 4: Deposit cashback into Euler as additional collateral
cast send $AMZN_TOKEN "approve(address,uint256)" $AMZN_VAULT 10000000000000000 \
  --private-key $OPERATOR_KEY --rpc-url $INK_RPC
cast send $AMZN_VAULT "deposit(uint256,address)" 10000000000000000 $DEMO_USER \
  --private-key $OPERATOR_KEY --rpc-url $INK_RPC

# Step 5: Verify — collateral went UP despite new debt
cast call $AMZN_VAULT "balanceOf(address)(uint256)" $DEMO_USER --rpc-url $INK_RPC
# 20010000000000000000 (20.01 AMZN, was 20)
cast call $USDC_VAULT "debtOf(address)(uint256)" $DEMO_USER --rpc-url $INK_RPC
# 50000000 ($50 debt)
cast call $USDC_VAULT "accountLiquidity(address,bool)(uint256,uint256)" $DEMO_USER false --rpc-url $INK_RPC
# collateral UP, capacity barely dipped
```

---

## 3. Process a $200 Tesla purchase (perk unlock)

`POST /api/payment/process` — the demo climax

```bash
# Step 1: Borrow 200 USDC
cast send $EVC "call(address,address,uint256,bytes)" \
  $USDC_VAULT $DEMO_USER 0 \
  $(cast calldata "borrow(uint256,address)" 200000000 $OPERATOR) \
  --private-key $OPERATOR_KEY --rpc-url $INK_RPC

# Step 2: Mint 3 TSLA cashback (generous rate for demo: 8 + 3 = 11 shares)
cast send $TSLA_TOKEN "mint(address,uint256)" $DEMO_USER 3000000000000000000 \
  --private-key $OPERATOR_KEY --rpc-url $INK_RPC

# Step 3: Deposit into Euler
cast send $TSLA_TOKEN "approve(address,uint256)" $TSLA_VAULT 3000000000000000000 \
  --private-key $OPERATOR_KEY --rpc-url $INK_RPC
cast send $TSLA_VAULT "deposit(uint256,address)" 3000000000000000000 $DEMO_USER \
  --private-key $OPERATOR_KEY --rpc-url $INK_RPC

# Step 4: TSLA > 10 shares — perk threshold crossed
cast call $TSLA_VAULT "balanceOf(address)(uint256)" $DEMO_USER --rpc-url $INK_RPC
# 11000000000000000000 (11 TSLA)
#
# Backend: user.tsla_balance > PERK_THRESHOLD[TSLA]
# Frontend: "Tesla FSD — Unlocked"
```

---

## 4. Final portfolio state

`GET /api/user/:id/portfolio`

```bash
cast call $USDC_VAULT "debtOf(address)(uint256)" $DEMO_USER --rpc-url $INK_RPC
# 250000000 ($250 total debt)

cast call $USDC_VAULT "accountLiquidity(address,bool)(uint256,uint256)" $DEMO_USER false --rpc-url $INK_RPC
# ~25394000000, 250000000
# Collateral $25,394 > Debt $250 — balance went UP
```

---

## 5. Perk eligibility

`GET /api/user/:id/perks`

```bash
# Backend reads each vault balance, compares to threshold
cast call $TSLA_VAULT "balanceOf(address)(uint256)" $DEMO_USER --rpc-url $INK_RPC  # 11 > 10 UNLOCKED
cast call $KO_VAULT   "balanceOf(address)(uint256)" $DEMO_USER --rpc-url $INK_RPC  # 30 > 25 UNLOCKED
cast call $NVDA_VAULT "balanceOf(address)(uint256)" $DEMO_USER --rpc-url $INK_RPC  # 100 > 50 UNLOCKED
cast call $AAPL_VAULT "balanceOf(address)(uint256)" $DEMO_USER --rpc-url $INK_RPC  # 50 > 20 UNLOCKED
cast call $AMZN_VAULT "balanceOf(address)(uint256)" $DEMO_USER --rpc-url $INK_RPC  # 20 > 15 UNLOCKED
cast call $NFLX_VAULT "balanceOf(address)(uint256)" $DEMO_USER --rpc-url $INK_RPC  # 3 < 5  (60%)
cast call $SPOT_VAULT "balanceOf(address)(uint256)" $DEMO_USER --rpc-url $INK_RPC  # 2 < 8  (25%)
```

Thresholds (backend-side):
| Token | Threshold | Perk |
|-------|-----------|------|
| TSLA | 10 | Free FSD subscription |
| KO | 25 | Annual merch box |
| NVDA | 50 | Early GPU access |
| AAPL | 20 | Free AppleCare+ |
| AMZN | 15 | Free Prime |
| NFLX | 5 | 30% off Premium |
| SPOT | 8 | Family plan 25% off |

---

## 6. Live price update (demo drama)

```bash
# NVDA earnings beat: $135 -> $200
# MockChainlinkFeed.setAnswer(newPrice) — same interface as real Chainlink
cast send $NVDA_FEED "setAnswer(int256)" 20000000000 \
  --private-key $OPERATOR_KEY --rpc-url $INK_RPC

# Borrow capacity jumps — 100 NVDA * $65 bump * 75% LTV = +$4,875
cast call $USDC_VAULT "accountLiquidity(address,bool)(uint256,uint256)" $DEMO_USER false --rpc-url $INK_RPC
```

---

## Backend route mapping

| Cast command | Express route | Trigger |
|---|---|---|
| `balanceOf` on vaults | `GET /api/user/:id/portfolio` | Page load |
| `accountLiquidity` | `GET /api/user/:id/portfolio` | Page load |
| `interestRate` | `GET /api/user/:id/portfolio` | Page load |
| `EVC.call(borrow)` | `POST /api/payment/process` | Bridge webhook |
| `token.mint` | `POST /api/payment/process` | After borrow (cashback) |
| `vault.deposit` | `POST /api/payment/process` | After mint |
| `balanceOf` for perks | `GET /api/user/:id/perks` | Page load |
| `feed.setAnswer` | `POST /api/admin/price` | Manual / oracle refresh |
