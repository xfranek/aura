#!/usr/bin/env bash
set -euo pipefail

FORK_URL="https://rpc-gel-sepolia.inkonchain.com"
LOCAL_RPC="http://127.0.0.1:8545"
PRIVATE_KEY="0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80"
EAS_ADDRESS="0x4200000000000000000000000000000000000021"
SCHEMA_REGISTRY_ADDRESS="0x4200000000000000000000000000000000000020"

echo ""
echo "╔══════════════════════════════════════════════════════════╗"
echo "║  xPerx — Full End-to-End Demo (Anvil Fork + Watcher)    ║"
echo "║  Attestation → Watcher → Transfer → Revocation Webhook  ║"
echo "╚══════════════════════════════════════════════════════════╝"
echo ""

# Ensure deps
if [ ! -d "node_modules" ]; then
  echo "[0] Installing dependencies..."
  bun install --silent
fi

# Step 1: Start Anvil fork
echo "[1/4] Starting Anvil fork of INK Sepolia..."
anvil --fork-url "$FORK_URL" --chain-id 763373 --silent &
ANVIL_PID=$!

cleanup() {
  echo ""
  echo "Shutting down Anvil (PID $ANVIL_PID)..."
  kill "$ANVIL_PID" 2>/dev/null || true
}
trap cleanup EXIT INT TERM

# Wait for Anvil
for i in $(seq 1 30); do
  if curl -s "$LOCAL_RPC" -X POST -H "Content-Type: application/json" \
    -d '{"jsonrpc":"2.0","method":"eth_blockNumber","params":[],"id":1}' \
    > /dev/null 2>&1; then
    echo "  Anvil ready!"
    break
  fi
  [ "$i" -eq 30 ] && echo "ERROR: Anvil timeout" && exit 1
  sleep 1
done

# Step 2: Build + Deploy
echo ""
echo "[2/4] Building and deploying contracts..."
forge build --silent

EAS_ADDRESS="$EAS_ADDRESS" \
SCHEMA_REGISTRY_ADDRESS="$SCHEMA_REGISTRY_ADDRESS" \
PRIVATE_KEY="$PRIVATE_KEY" \
forge script script/Deploy.s.sol:DeployScript \
  --rpc-url "$LOCAL_RPC" \
  --private-key "$PRIVATE_KEY" \
  --broadcast \
  --silent 2>&1 | tail -5

if [ ! -f ".env.deploy" ]; then
  echo "ERROR: deployment failed"
  exit 1
fi

echo ""
echo "[3/4] Deployed contracts:"
cat .env.deploy
source .env.deploy

# Step 3: Run full demo (attestation + watcher + transfer + webhooks)
echo ""
echo "[4/4] Running full demo with watcher + webhooks..."
echo ""
RPC_URL="$LOCAL_RPC" \
EAS_ADDRESS="$EAS_ADDRESS" \
MOCK_TOKEN_ADDRESS="$MOCK_TOKEN_ADDRESS" \
SCHEMA_UID="$SCHEMA_UID" \
VERIFIER_ADDRESS="$VERIFIER_ADDRESS" \
bunx tsx ts/full-demo.ts
