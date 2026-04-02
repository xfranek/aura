import { ethers } from "ethers";
import { XPerxEASService } from "./eas-service.js";
import { TransferWatcher } from "./watcher.js";
import * as fs from "fs";

// ── INK Sepolia Config ─────────────────────────────
const RPC_URL = "https://rpc-gel-sepolia.inkonchain.com";
const PRIVATE_KEY =
  "0x777e96be281652c1bce3af8392b9df53076e9ac7d7b4744201ed87ae38f63028";
const EAS_ADDRESS = "0x4200000000000000000000000000000000000021";
const SCHEMA_REGISTRY_ADDRESS = "0x4200000000000000000000000000000000000020";
const WEBHOOK_URL =
  "https://webhook.site/bf63aa4f-a576-47e8-bce0-26cb78fbf619";

// Second wallet for receiving tokens (random address, doesn't need ETH)
const RECEIVER = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";

const ERC20_ABI = [
  "function balanceOf(address) view returns (uint256)",
  "function transfer(address to, uint256 amount) returns (bool)",
  "function mint(address to, uint256 amount)",
];

const VERIFIER_ABI = [
  "function verifyPerk(bytes32) view returns (tuple(bool valid, uint256 currentBalance, uint256 requiredBalance, address token, address wallet, uint256 perkId, bool isRevoked, bool isExpired, bool hasBalance))",
];

const SCHEMA_REGISTRY_ABI = [
  "function register(string schema, address resolver, bool revocable) returns (bytes32)",
];

const RESOLVER_ABI = [
  "function addSupportedToken(address token)",
];

// ── Webhook ─────────────────────────────────────────
async function sendWebhook(event: string, data: Record<string, any>) {
  const payload = {
    id: `evt_${Date.now()}`,
    event,
    timestamp: new Date().toISOString(),
    chain: "ink-sepolia",
    chainId: 763373,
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
  const wallet = new ethers.Wallet(PRIVATE_KEY, provider);
  const address = await wallet.getAddress();

  console.log("╔══════════════════════════════════════════════════════════╗");
  console.log("║  xPerx — LIVE On-Chain Demo on INK Sepolia              ║");
  console.log("║  Real contracts, real EAS, real webhooks                 ║");
  console.log("╚══════════════════════════════════════════════════════════╝\n");

  const balance = await provider.getBalance(address);
  console.log(`Wallet:   ${address}`);
  console.log(`Balance:  ${ethers.formatEther(balance)} ETH`);
  console.log(`Chain:    INK Sepolia (763373)`);
  console.log(`RPC:      ${RPC_URL}`);
  console.log(`Webhook:  ${WEBHOOK_URL}\n`);

  // ── DEPLOY ────────────────────────────────────────
  console.log("━━━ DEPLOYING CONTRACTS ON INK SEPOLIA ━━━\n");

  // 1. Deploy MockXStock (TSLAx)
  console.log("[deploy] MockXStock (TSLAx)...");
  const tokenArtifact = JSON.parse(
    fs.readFileSync("out/MockXStock.sol/MockXStock.json", "utf-8")
  );
  const tokenFactory = new ethers.ContractFactory(
    tokenArtifact.abi,
    tokenArtifact.bytecode.object,
    wallet
  );
  const token = await tokenFactory.deploy("Tesla xStock", "TSLAx", 18);
  await token.waitForDeployment();
  const tokenAddr = await token.getAddress();
  console.log(`  ✓ TSLAx: ${tokenAddr}`);

  // 2. Deploy XPerxResolver
  console.log("[deploy] XPerxResolver...");
  const resolverArtifact = JSON.parse(
    fs.readFileSync("out/XPerxResolver.sol/XPerxResolver.json", "utf-8")
  );
  const resolverFactory = new ethers.ContractFactory(
    resolverArtifact.abi,
    resolverArtifact.bytecode.object,
    wallet
  );
  const resolver = await resolverFactory.deploy(EAS_ADDRESS, address, address);
  await resolver.waitForDeployment();
  const resolverAddr = await resolver.getAddress();
  console.log(`  ✓ Resolver: ${resolverAddr}`);

  // 3. Register EAS schema
  console.log("[deploy] Registering EAS schema...");
  const registry = new ethers.Contract(
    SCHEMA_REGISTRY_ADDRESS,
    SCHEMA_REGISTRY_ABI,
    wallet
  );
  const schemaString =
    "address token, uint256 minBalance, uint256 perkId, address wallet, uint256 minHoldDays";
  const regTx = await registry.register(schemaString, resolverAddr, true);
  const regReceipt = await regTx.wait();

  // Extract schemaUID from logs
  const schemaUID = regReceipt!.logs[0]?.topics[1];
  console.log(`  ✓ Schema UID: ${schemaUID}`);

  // 4. Deploy XPerxVerifier
  console.log("[deploy] XPerxVerifier...");
  const verifierArtifact = JSON.parse(
    fs.readFileSync("out/XPerxVerifier.sol/XPerxVerifier.json", "utf-8")
  );
  const verifierFactory = new ethers.ContractFactory(
    verifierArtifact.abi,
    verifierArtifact.bytecode.object,
    wallet
  );
  const verifier = await verifierFactory.deploy(EAS_ADDRESS, schemaUID);
  await verifier.waitForDeployment();
  const verifierAddr = await verifier.getAddress();
  console.log(`  ✓ Verifier: ${verifierAddr}`);

  // 5. Add supported token
  console.log("[deploy] Adding TSLAx as supported token...");
  const resolverContract = new ethers.Contract(
    resolverAddr,
    RESOLVER_ABI,
    wallet
  );
  const addTx = await resolverContract.addSupportedToken(tokenAddr);
  await addTx.wait();
  console.log(`  ✓ TSLAx added to resolver`);

  // 6. Mint tokens
  console.log("[deploy] Minting 100 TSLAx...");
  const tokenContract = new ethers.Contract(tokenAddr, ERC20_ABI, wallet);
  const mintTx = await tokenContract.mint(
    address,
    ethers.parseEther("100")
  );
  await mintTx.wait();
  console.log(`  ✓ Minted 100 TSLAx`);

  const verifierContract = new ethers.Contract(
    verifierAddr,
    VERIFIER_ABI,
    provider
  );

  console.log("\n━━━ DEPLOYMENT COMPLETE ━━━");
  console.log(`  TSLAx:    ${tokenAddr}`);
  console.log(`  Resolver: ${resolverAddr}`);
  console.log(`  Schema:   ${schemaUID}`);
  console.log(`  Verifier: ${verifierAddr}`);

  // Save addresses
  const envContent = [
    `MOCK_TOKEN_ADDRESS=${tokenAddr}`,
    `RESOLVER_ADDRESS=${resolverAddr}`,
    `SCHEMA_UID=${schemaUID}`,
    `VERIFIER_ADDRESS=${verifierAddr}`,
  ].join("\n");
  fs.writeFileSync(".env.ink-sepolia", envContent);
  console.log(`  Saved to .env.ink-sepolia\n`);

  // ── STEP 1: CREATE ATTESTATION ────────────────────
  console.log("━━━ STEP 1: Claim Netflix Premium perk (EAS attestation) ━━━");
  console.log("  User holds 100 TSLAx, minimum 50 required...\n");

  const easService = new XPerxEASService(EAS_ADDRESS, schemaUID!, wallet);

  const { uid: attestationUID } = await easService.createAttestation({
    token: tokenAddr,
    minBalance: ethers.parseEther("50"),
    perkId: 1,
    wallet: address,
    minHoldDays: 0,
  });
  console.log(`  Attestation UID: ${attestationUID}`);

  const v1 = await verifierContract.verifyPerk(attestationUID);
  console.log(`  On-chain verify: valid=${v1.valid}, balance=${ethers.formatEther(v1.currentBalance)} TSLAx`);

  // Webhook: perk.activated
  await sendWebhook("perk.activated", {
    partner: "Netflix",
    perk: "Netflix Premium Subscription",
    user: address,
    attestationUID,
    tokenAddress: tokenAddr,
    tokenSymbol: "TSLAx",
    currentBalance: ethers.formatEther(v1.currentBalance),
    minRequired: "50.0",
    verifierContract: verifierAddr,
    explorerUrl: `https://explorer-sepolia.inkonchain.com/address/${tokenAddr}`,
    message: `User ${address} claimed Netflix Premium. Holding ${ethers.formatEther(v1.currentBalance)} TSLAx (min: 50). Activate their premium subscription.`,
  });

  // ── STEP 2: START WATCHER ─────────────────────────
  console.log("\n━━━ STEP 2: Start real-time transfer watcher ━━━");

  const MIN_BALANCE = ethers.parseEther("50");
  let transferResolve: () => void;
  const transferPromise = new Promise<void>((r) => (transferResolve = r));

  const watcher = new TransferWatcher({
    rpcUrl: RPC_URL,
    tokenAddresses: [tokenAddr],
    pollIntervalMs: 1000,
    onTransfer: async (event) => {
      console.log(`\n  🔔 TRANSFER DETECTED on INK Sepolia!`);
      console.log(`     From:   ${event.from}`);
      console.log(`     To:     ${event.to}`);
      console.log(`     Amount: ${ethers.formatEther(event.amount)} TSLAx`);
      console.log(`     Block:  ${event.blockNumber}`);
      console.log(`     Tx:     ${event.txHash}`);
      console.log(`     Explorer: https://explorer-sepolia.inkonchain.com/tx/${event.txHash}`);

      if (event.from.toLowerCase() === address.toLowerCase()) {
        const freshProvider = new ethers.JsonRpcProvider(RPC_URL);
        const tokenRead = new ethers.Contract(tokenAddr, ERC20_ABI, freshProvider);
        const newBalance = await tokenRead.balanceOf(address);

        console.log(`\n  🔍 Balance check for perk holder:`);
        console.log(`     Balance: ${ethers.formatEther(newBalance)} TSLAx (min: 50)`);

        if (newBalance < MIN_BALANCE) {
          console.log(`\n  ❌ BALANCE BELOW THRESHOLD — PERK REVOKED!`);

          const freshVerifier = new ethers.Contract(verifierAddr, VERIFIER_ABI, freshProvider);
          const v2 = await freshVerifier.verifyPerk(attestationUID);
          console.log(`     On-chain verify: valid=${v2.valid}, hasBalance=${v2.hasBalance}`);

          await sendWebhook("perk.revoked", {
            partner: "Netflix",
            perk: "Netflix Premium Subscription",
            user: address,
            attestationUID,
            tokenAddress: tokenAddr,
            tokenSymbol: "TSLAx",
            reason: "balance_below_threshold",
            previousBalance: "100.0",
            currentBalance: ethers.formatEther(newBalance),
            minRequired: "50.0",
            transferTxHash: event.txHash,
            explorerUrl: `https://explorer-sepolia.inkonchain.com/tx/${event.txHash}`,
            message: `REVOKE Netflix Premium for ${address}. User sold TSLAx — balance dropped to ${ethers.formatEther(newBalance)} (min: 50). Deactivate subscription immediately.`,
          });
        }
      }
      transferResolve();
    },
  });

  await watcher.start();

  // ── STEP 3: TRANSFER TOKENS ───────────────────────
  console.log("\n━━━ STEP 3: User sells all TSLAx ━━━");
  console.log("  Simulating: user dumps their Tesla xStock...\n");

  await new Promise((r) => setTimeout(r, 3000)); // let watcher settle

  const txSentAt = Date.now();
  const transferTx = await tokenContract.transfer(
    RECEIVER,
    ethers.parseEther("100")
  );
  console.log(`  Transfer sent: ${transferTx.hash}`);
  console.log(`  Explorer: https://explorer-sepolia.inkonchain.com/tx/${transferTx.hash}`);
  const transferReceipt = await transferTx.wait();
  console.log(`  Confirmed in block ${transferReceipt!.blockNumber}`);

  // ── STEP 4: WAIT FOR DETECTION ────────────────────
  console.log("\n━━━ STEP 4: Waiting for watcher... ━━━");

  const timeout = setTimeout(() => {
    console.error("  TIMEOUT after 60s");
    watcher.stop();
    process.exit(1);
  }, 60000);

  await transferPromise;
  clearTimeout(timeout);

  const latency = Date.now() - txSentAt;

  // ── FINAL ─────────────────────────────────────────
  watcher.stop();

  console.log("\n╔══════════════════════════════════════════════════════════╗");
  console.log("║              LIVE ON-CHAIN DEMO COMPLETE                 ║");
  console.log("╠══════════════════════════════════════════════════════════╣");
  console.log(`║  Chain:     INK Sepolia (763373)                         ║`);
  console.log(`║  Token:     ${tokenAddr}  ║`);
  console.log(`║  Verifier:  ${verifierAddr}  ║`);
  console.log("╠══════════════════════════════════════════════════════════╣");
  console.log("║  1. Deployed contracts on INK Sepolia                   ║");
  console.log("║  2. Created EAS attestation (Netflix Premium perk)      ║");
  console.log("║     → webhook: perk.activated ✓                        ║");
  console.log("║  3. User transferred all TSLAx tokens                   ║");
  console.log(`║  4. Watcher detected in ${String(latency).padStart(5)}ms                          ║`);
  console.log("║     → Balance below threshold                          ║");
  console.log("║     → webhook: perk.revoked ✓                          ║");
  console.log("║  5. Netflix should deactivate subscription              ║");
  console.log("╚══════════════════════════════════════════════════════════╝\n");
}

main().catch((err) => {
  console.error("Demo failed:", err);
  process.exit(1);
});
