# xPerx Blockchain

This package holds the smart contracts for xPerx.

The idea is simple:
- a trusted backend creates an attestation for a user
- the resolver checks the user holds enough supported tokens
- the verifier checks the attestation is still valid later
- batch verification can be done in strict or safe mode

## Main contracts

### `XPerxResolver`
- Runs during attestation creation
- Only allows a `trustedAttester` to create xPerx attestations
- Lets the admin rotate the trusted attester without redeploying the schema
- Checks the token is supported
- Checks the wallet in the data matches the recipient
- Checks the wallet has enough effective balance
- Supports per-perk source config:
  - wallet-only balance
  - wallet + ERC-4626-style vault underlying via `convertToAssets(balanceOf(wallet))`
  - `sharesOf()` fallback for rebasing xStocks, with `balanceOf()` fallback
- Requires the attestation to be revocable
- Rejects zero-address and no-op admin configuration mistakes

### `XPerxVerifier`
- Read-only contract
- Reads an attestation from EAS
- Checks it uses the right schema
- Checks it is not revoked
- Checks it is not expired
- Checks the wallet still has enough effective balance using the resolver source config
- Supports strict single/batch verification and a safe batch mode for mixed inputs

### `MockXStock`
- Simple ERC-20 used for tests and demos

## Security model

The most important rule is:

`Only the trusted attester can issue xPerx attestations.`

Without this rule, anyone could call EAS directly and mint their own perk attestation.  
That is now blocked in the resolver.

The verifier is the second safety layer. Even after an attestation is created, it only returns `valid = true` if the wallet still holds enough tokens right now.

Vault support: yes. The updated resolver/verifier work with Euler-style vault holdings, but only after the backend/admin sets `setSourceConfig(token, perkId, useVault=true, vault, balanceMethod)` for the given perk. Without that source config, they default to wallet-only balance checks.

Important: `minHoldDays` is part of the attested payload, but the holding-period rule is still enforced offchain by the xPerx backend and watcher. The contract layer intentionally verifies balance ownership and attestation integrity, not historical holding time.

## Tests

The test suite covers:
- happy paths
- access control
- admin rotation and trusted-attester rotation
- bad tokens
- wallet mismatch
- revoked and expired attestations
- strict and safe batch verification
- flashloan and self-attestation attack paths
- deployment script behavior

Run tests:

```bash
forge test -vvv
```

Check coverage:

```bash
forge coverage --report summary
```

Current coverage is above 90%.

Latest local run before deploy:

```bash
forge build
forge test -q
```

Both passed on April 2, 2026 after the vault-support changes.

## Ink Sepolia Deployment

Deployed on April 2, 2026:

- `MockXStock`: `0x633DAaE421e30E0Bf1131bDa24d7B6AAdabcf35E`
- `XPerxResolver`: `0xfaf1e7512Bffb1454EE8E30529E2044e09F0DAA1`
- `XPerxVerifier`: `0x185dd895d5B947b7ab69F6Abe3b603C89Ab88F2B`
- `Schema UID`: `0xe30e6534812980939201c1646ccd56fa0b8e52a4a645dfde99248b78fdcec2cf`
- `Deployment script tx`: `0x777e96be281652c1bce3af8392b9df53076e9ac7d7b4744201ed87ae38f63028`

Deployment anchor (main references for quick test):

- Resolver contract: `0xfaf1e7512Bffb1454EE8E30529E2044e09F0DAA1`
- Verifier contract: `0x185dd895d5B947b7ab69F6Abe3b603C89Ab88F2B`
- Schema UID: `0xe30e6534812980939201c1646ccd56fa0b8e52a4a645dfde99248b78fdcec2cf`
- Deploy tx: `0x777e96be281652c1bce3af8392b9df53076e9ac7d7b4744201ed87ae38f63028`

Relevant transaction hashes:

- `MockXStock`: `0xf7deece2d1af37eb7a2ebc57171c55e37ed4b9af223e3e58e59c78bf174d6235`
- `XPerxResolver`: `0x6cb0470cb9af7e9d3a70a3eb827fb44da926c0c3b9e9588036d69c94b5f5b9b1`
- `Schema register`: `0x7d4c2e5a1b739c8b7c3e791cd5dca55cb826865fad069aa778bb18c753f77208`
- `XPerxVerifier`: `0x5b605ecfb49854ca72dcdf998eef22a77c2ae3c95ca1db1f156bb1c3904f9dc2`

The backend defaults in `xperx/packages/backend/src/config/chains.ts` now point at these deployed addresses.

## Deploy

Set these env vars first:
- `PRIVATE_KEY`
- `EAS_ADDRESS`
- `SCHEMA_REGISTRY_ADDRESS`

Then run:

```bash
forge script script/Deploy.s.sol:DeployScript --broadcast
```

The script deploys:
- `MockXStock`
- `XPerxResolver`
- `XPerxVerifier`

It also writes the deployed addresses to `.env.deploy`.

## Simulator

There are two useful local simulator paths:

1. Contract-level watcher/webhook flow:

```bash
cd xperx/packages/blockchain
./run-full-demo.sh
```

2. Full Berkshire end-to-end demo:

```bash
cd xperx
bun run scripts/e2e-berkshire-demo.ts
```

Both use a local INK Sepolia fork for repeatable testing.

## Files to know

- [`src/XPerxResolver.sol`](./src/XPerxResolver.sol)
- [`src/XPerxVerifier.sol`](./src/XPerxVerifier.sol)
- [`script/Deploy.s.sol`](./script/Deploy.s.sol)
- [`test/XPerx.t.sol`](./test/XPerx.t.sol)
- [`test/XPerxCoverage.t.sol`](./test/XPerxCoverage.t.sol)
