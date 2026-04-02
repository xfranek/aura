import { ethers } from "ethers";
import { XPerxEASService } from "./eas-service.js";
import { TransferWatcher } from "./watcher.js";
import * as fs from "fs";

// ── Config ──────────────────────────────────────────
const RPC_URL = process.env.RPC_URL || "http://127.0.0.1:8545";
const EAS_ADDRESS = process.env.EAS_ADDRESS!;
const SCHEMA_UID = process.env.SCHEMA_UID!;
const TOKEN_ADDRESS = process.env.MOCK_TOKEN_ADDRESS!;
const VERIFIER_ADDRESS = process.env.VERIFIER_ADDRESS!;
const WEBHOOK_URL =
  "https://webhook.site/bf63aa4f-a576-47e8-bce0-26cb78fbf619";

// Anvil default accounts
const DEPLOYER_KEY =
  "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";
const RECEIVER_KEY =
  "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d";

const ERC20_ABI = [
  "function balanceOf(address) view returns (uint256)",
  "function transfer(address to, uint256 amount) returns (bool)",
];

const VERIFIER_ABI = [
  "function verifyPerk(bytes32) view returns (tuple(bool valid, uint256 currentBalance, uint256 requiredBalance, address token, address wallet, uint256 perkId, bool isRevoked, bool isExpired, bool hasBalance))",
];

// ── Webhook helper ──────────────────────────────────
async function sendWebhook(event: string, data: Record<string, any>) {
  const payload = {
    id: `evt_${Date.now()}`,
    event,
    timestamp: new Date().toISOString(),
    data,
  };

  console.log(`\n  📡 Sending webhook: ${event}`);

  try {
    const res = await fetch(WEBHOOK_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload, null, 2),
    });
    console.log(`  📡 Webhook delivered: ${res.status} ${res.statusText}`);
  } catch (err) {
    console.error(`  📡 Webhook failed:`, (err as Error).message);
  }
}

// ── Main ────────────────────────────────────────────
async function main() {
  const provider = new ethers.JsonRpcProvider(RPC_URL);
  const deployer = new ethers.Wallet(DEPLOYER_KEY, provider);
  const receiver = new ethers.Wallet(RECEIVER_KEY, provider);
  const deployerAddr = await deployer.getAddress();
  const receiverAddr = await receiver.getAddress();

  const token = new ethers.Contract(TOKEN_ADDRESS, ERC20_ABI, deployer);
  const verifier = new ethers.Contract(VERIFIER_ADDRESS, VERIFIER_ABI, provider);

  console.log("╔══════════════════════════════════════════════════════╗");
  console.log("║   xPerx Full Demo — Attestation + Watcher + Webhook ║");
  console.log("╚══════════════════════════════════════════════════════╝\n");

  console.log(`RPC:      ${RPC_URL}`);
  console.log(`EAS:      ${EAS_ADDRESS}`);
  console.log(`Token:    ${TOKEN_ADDRESS}`);
  console.log(`Verifier: ${VERIFIER_ADDRESS}`);
  console.log(`Webhook:  ${WEBHOOK_URL}`);
  console.log(`User:     ${deployerAddr}`);

  const bal = await token.balanceOf(deployerAddr);
  console.log(`Balance:  ${ethers.formatEther(bal)} TSLAx\n`);

  // ── STEP 1: Create EAS Attestation ────────────────
  console.log("━━━ STEP 1: Claim Netflix Premium perk (EAS attestation) ━━━");
  console.log("  User holds 100 TSLAx, needs minimum 50 to qualify...");

  const easService = new XPerxEASService(EAS_ADDRESS, SCHEMA_UID, deployer);

  const { uid: attestationUID } = await easService.createAttestation({
    token: TOKEN_ADDRESS,
    minBalance: ethers.parseEther("50"),
    perkId: 1,
    wallet: deployerAddr,
    minHoldDays: 0,
  });

  console.log(`  Attestation created: ${attestationUID}`);

  // Verify on-chain
  const v1 = await verifier.verifyPerk(attestationUID);
  console.log(`  Verification: valid=${v1.valid}, balance=${ethers.formatEther(v1.currentBalance)} TSLAx`);

  // Send perk.activated webhook
  await sendWebhook("perk.activated", {
    partner: "Netflix",
    perk: "Netflix Premium Subscription",
    user: deployerAddr,
    attestationUID,
    tokenSymbol: "TSLAx",
    minBalance: "50.0",
    currentBalance: ethers.formatEther(v1.currentBalance),
    message: `User ${deployerAddr.slice(0, 8)}... claimed Netflix Premium. Holding ${ethers.formatEther(v1.currentBalance)} TSLAx (min: 50). Activate their subscription.`,
  });

  // ── STEP 2: Start Transfer Watcher ────────────────
  console.log("\n━━━ STEP 2: Start real-time transfer watcher ━━━");

  const MIN_BALANCE = ethers.parseEther("50");
  let transferDetectedResolve: () => void;
  const transferDetected = new Promise<void>(
    (r) => (transferDetectedResolve = r)
  );

  const watcher = new TransferWatcher({
    rpcUrl: RPC_URL,
    tokenAddresses: [TOKEN_ADDRESS],
    pollIntervalMs: 500,
    onTransfer: async (event) => {
      console.log(`\n  🔔 TRANSFER DETECTED!`);
      console.log(`     From:   ${event.from}`);
      console.log(`     To:     ${event.to}`);
      console.log(`     Amount: ${ethers.formatEther(event.amount)} TSLAx`);
      console.log(`     Block:  ${event.blockNumber}`);
      console.log(`     Tx:     ${event.txHash}`);

      // Check if sender has active perk and balance dropped
      if (event.from.toLowerCase() === deployerAddr.toLowerCase()) {
        const freshProvider = new ethers.JsonRpcProvider(RPC_URL);
        const tokenRead = new ethers.Contract(TOKEN_ADDRESS, ERC20_ABI, freshProvider);
        const newBalance = await tokenRead.balanceOf(deployerAddr);

        console.log(`\n  🔍 Checking balance for perk holder...`);
        console.log(`     New balance: ${ethers.formatEther(newBalance)} TSLAx`);
        console.log(`     Min required: ${ethers.formatEther(MIN_BALANCE)} TSLAx`);

        if (newBalance < MIN_BALANCE) {
          console.log(`\n  ❌ BALANCE BELOW THRESHOLD — REVOKING PERK!`);

          // Verify on-chain (balance check will fail)
          const verifierFresh = new ethers.Contract(VERIFIER_ADDRESS, VERIFIER_ABI, freshProvider);
          const v2 = await verifierFresh.verifyPerk(attestationUID);
          console.log(`     On-chain verification: valid=${v2.valid}, hasBalance=${v2.hasBalance}`);

          // Send perk.revoked webhook
          await sendWebhook("perk.revoked", {
            partner: "Netflix",
            perk: "Netflix Premium Subscription",
            user: deployerAddr,
            attestationUID,
            tokenSymbol: "TSLAx",
            reason: "balance_below_threshold",
            previousBalance: ethers.formatEther(v1.currentBalance),
            currentBalance: ethers.formatEther(newBalance),
            minRequired: "50.0",
            transferTxHash: event.txHash,
            message: `REVOKE Netflix Premium for ${deployerAddr.slice(0, 8)}... — sold TSLAx. Balance dropped from ${ethers.formatEther(v1.currentBalance)} to ${ethers.formatEther(newBalance)} (min: 50). Deactivate their subscription immediately.`,
          });
        }
      }

      transferDetectedResolve();
    },
  });

  await watcher.start();

  // ── STEP 3: User sells tokens ─────────────────────
  console.log("\n━━━ STEP 3: User sells all TSLAx (transfers to another wallet) ━━━");
  console.log("  Simulating: User sells their Tesla xStock position...\n");

  // Small delay so watcher is polling
  await new Promise((r) => setTimeout(r, 2000));

  const txSentAt = Date.now();
  const tx = await token.transfer(receiverAddr, bal);
  console.log(`  Transfer sent: ${tx.hash}`);
  const receipt = await tx.wait();
  console.log(`  Confirmed in block ${receipt!.blockNumber}`);

  // ── STEP 4: Wait for watcher ──────────────────────
  console.log("\n━━━ STEP 4: Waiting for watcher to detect and react... ━━━");

  const timeout = setTimeout(() => {
    console.error("  TIMEOUT after 30s");
    watcher.stop();
    process.exit(1);
  }, 30000);

  await transferDetected;
  clearTimeout(timeout);

  const latency = Date.now() - txSentAt;

  // ── STEP 5: Final state ───────────────────────────
  console.log("\n━━━ STEP 5: Final state ━━━");

  const finalBal = await token.balanceOf(deployerAddr);
  const freshVerifier = new ethers.Contract(
    VERIFIER_ADDRESS,
    VERIFIER_ABI,
    new ethers.JsonRpcProvider(RPC_URL)
  );
  const vFinal = await freshVerifier.verifyPerk(attestationUID);

  console.log(`  User balance:     ${ethers.formatEther(finalBal)} TSLAx`);
  console.log(`  Perk valid:       ${vFinal.valid}`);
  console.log(`  Has balance:      ${vFinal.hasBalance}`);
  console.log(`  Detection time:   ${latency}ms`);

  watcher.stop();

  console.log("\n╔══════════════════════════════════════════════════════╗");
  console.log("║                    DEMO COMPLETE                     ║");
  console.log("╠══════════════════════════════════════════════════════╣");
  console.log("║  1. User claimed Netflix Premium (EAS attestation)  ║");
  console.log("║     → webhook: perk.activated sent to Netflix       ║");
  console.log("║  2. Watcher started monitoring TSLAx transfers      ║");
  console.log("║  3. User sold all TSLAx tokens                      ║");
  console.log("║  4. Watcher detected transfer in " + String(latency).padStart(5) + "ms            ║");
  console.log("║     → Balance below threshold detected              ║");
  console.log("║     → webhook: perk.revoked sent to Netflix         ║");
  console.log("║  5. Netflix deactivates user's premium subscription ║");
  console.log("╚══════════════════════════════════════════════════════╝\n");
}

main().catch((err) => {
  console.error("Demo failed:", err);
  process.exit(1);
});
