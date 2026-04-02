#!/usr/bin/env bash
set -euo pipefail

FORK_URL="https://rpc-gel-sepolia.inkonchain.com"
LOCAL_RPC="http://127.0.0.1:8545"
PRIVATE_KEY="0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80"
EAS_ADDRESS="0x4200000000000000000000000000000000000021"
SCHEMA_REGISTRY_ADDRESS="0x4200000000000000000000000000000000000020"

echo "============================================"
echo "   xPerx Blockchain PoC — INK Sepolia Fork"
echo "============================================"
echo ""

# Ensure deps are installed
if [ ! -d "node_modules" ]; then
  echo "[0/5] Installing dependencies..."
  bun install --silent
fi

# Step 1: Start Anvil fork
echo "[1/5] Starting Anvil fork of INK Sepolia..."
anvil --fork-url "$FORK_URL" --chain-id 763373 --silent &
ANVIL_PID=$!

cleanup() {
  echo ""
  echo "Cleaning up Anvil (PID $ANVIL_PID)..."
  kill "$ANVIL_PID" 2>/dev/null || true
}
trap cleanup EXIT INT TERM

# Wait for Anvil to be ready
echo "  Waiting for Anvil..."
for i in $(seq 1 30); do
  if curl -s "$LOCAL_RPC" -X POST -H "Content-Type: application/json" \
    -d '{"jsonrpc":"2.0","method":"eth_blockNumber","params":[],"id":1}' \
    > /dev/null 2>&1; then
    echo "  Anvil ready!"
    break
  fi
  if [ "$i" -eq 30 ]; then
    echo "  ERROR: Anvil failed to start after 30 seconds"
    exit 1
  fi
  sleep 1
done

# Step 2: Build contracts
echo ""
echo "[2/5] Building contracts..."
forge build --silent

# Step 3: Deploy via Forge script
echo ""
echo "[3/5] Deploying contracts on Anvil fork..."
EAS_ADDRESS="$EAS_ADDRESS" \
SCHEMA_REGISTRY_ADDRESS="$SCHEMA_REGISTRY_ADDRESS" \
PRIVATE_KEY="$PRIVATE_KEY" \
forge script script/Deploy.s.sol:DeployScript \
  --rpc-url "$LOCAL_RPC" \
  --private-key "$PRIVATE_KEY" \
  --broadcast \
  --silent 2>&1 | tail -5

# Step 4: Read deployed addresses
echo ""
echo "[4/5] Deployed addresses:"
if [ ! -f ".env.deploy" ]; then
  echo "  ERROR: .env.deploy not found — deployment may have failed"
  exit 1
fi
cat .env.deploy
source .env.deploy

# Step 5: Run TypeScript demo
echo ""
echo "[5/5] Running full demo flow..."
PRIVATE_KEY="$PRIVATE_KEY" \
RPC_URL="$LOCAL_RPC" \
EAS_ADDRESS="$EAS_ADDRESS" \
MOCK_TOKEN_ADDRESS="$MOCK_TOKEN_ADDRESS" \
SCHEMA_UID="$SCHEMA_UID" \
VERIFIER_ADDRESS="$VERIFIER_ADDRESS" \
bunx tsx ts/demo.ts
