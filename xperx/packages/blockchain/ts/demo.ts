import { ethers } from "ethers";
import { XPerxEASService } from "./eas-service.js";
import * as fs from "fs";
import * as path from "path";

// Anvil default accounts
const ACCOUNT_0_KEY =
  "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";
const ACCOUNT_1_KEY =
  "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d";
const ACCOUNT_1_ADDR = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";

// Minimal ABIs
const ERC20_ABI = [
  "function balanceOf(address) view returns (uint256)",
  "function transfer(address to, uint256 amount) returns (bool)",
];

const VERIFIER_ABI = [
  "function verifyPerk(bytes32 attestationUID) external view returns (tuple(bool valid, uint256 currentBalance, uint256 requiredBalance, address token, address wallet, uint256 perkId, bool isRevoked, bool isExpired, bool hasBalance))",
];

function logResult(
  step: string,
  result: {
    valid: boolean;
    currentBalance: bigint;
    requiredBalance: bigint;
    isRevoked: boolean;
    hasBalance: boolean;
  }
) {
  const balance = ethers.formatEther(result.currentBalance);
  const required = ethers.formatEther(result.requiredBalance);
  console.log(
    `  ${step}: valid=${result.valid} | balance=${balance} (min: ${required}) | revoked=${result.isRevoked} | hasBalance=${result.hasBalance}`
  );
}

async function main() {
  const rpcUrl = process.env.RPC_URL || "http://127.0.0.1:8545";
  const easAddress = process.env.EAS_ADDRESS!;
  const schemaUID = process.env.SCHEMA_UID!;
  const tokenAddress = process.env.MOCK_TOKEN_ADDRESS!;
  const verifierAddress = process.env.VERIFIER_ADDRESS!;

  console.log("\n=== xPerx Full Demo Flow ===\n");
  console.log(`RPC:      ${rpcUrl}`);
  console.log(`EAS:      ${easAddress}`);
  console.log(`Schema:   ${schemaUID}`);
  console.log(`Token:    ${tokenAddress}`);
  console.log(`Verifier: ${verifierAddress}`);

  const provider = new ethers.JsonRpcProvider(rpcUrl);
  const deployer = new ethers.Wallet(ACCOUNT_0_KEY, provider);
  const receiver = new ethers.Wallet(ACCOUNT_1_KEY, provider);
  const deployerAddr = await deployer.getAddress();

  const token = new ethers.Contract(tokenAddress, ERC20_ABI, deployer);
  const verifier = new ethers.Contract(
    verifierAddress,
    VERIFIER_ABI,
    provider
  );
  const easService = new XPerxEASService(easAddress, schemaUID, deployer);

  const startBalance = await token.balanceOf(deployerAddr);
  console.log(
    `\nDeployer balance: ${ethers.formatEther(startBalance)} TSLAx\n`
  );

  // Step A: Create attestation
  console.log("[A] Creating attestation (minBalance=50 TSLAx)...");
  const { uid, txHash } = await easService.createAttestation({
    token: tokenAddress,
    minBalance: ethers.parseEther("50"),
    perkId: 1,
    wallet: deployerAddr,
    minHoldDays: 7,
  });
  console.log(`  Attestation UID: ${uid}`);
  console.log(`  Tx hash: ${txHash}`);

  // Step B: Verify (should be VALID)
  console.log("\n[B] Verifying attestation...");
  let result = await verifier.verifyPerk(uid);
  logResult("RESULT", result);

  // Step C: Transfer all tokens away
  console.log("\n[C] Transferring 100 TSLAx to another wallet...");
  const tx1 = await token.transfer(ACCOUNT_1_ADDR, ethers.parseEther("100"));
  await tx1.wait();
  console.log(`  Transfer tx: ${tx1.hash}`);

  // Step D: Verify (should be INVALID)
  console.log("\n[D] Verifying after transfer...");
  result = await verifier.verifyPerk(uid);
  logResult("RESULT", result);

  // Step E: Transfer tokens back (buyback)
  console.log("\n[E] Buying tokens back (transfer from receiver)...");
  const tokenAsReceiver = new ethers.Contract(
    tokenAddress,
    ERC20_ABI,
    receiver
  );
  const tx2 = await tokenAsReceiver.transfer(
    deployerAddr,
    ethers.parseEther("100")
  );
  await tx2.wait();
  console.log(`  Buyback tx: ${tx2.hash}`);

  // Step F: Verify (should be VALID again)
  console.log("\n[F] Verifying after buyback...");
  result = await verifier.verifyPerk(uid);
  logResult("RESULT", result);

  // Step G: Revoke attestation (fresh signer to avoid stale nonce)
  console.log("\n[G] Revoking attestation...");
  const freshProvider = new ethers.JsonRpcProvider(rpcUrl);
  const freshSigner = new ethers.Wallet(ACCOUNT_0_KEY, freshProvider);
  const freshEasService = new XPerxEASService(easAddress, schemaUID, freshSigner);
  const revokeTxHash = await freshEasService.revokeAttestation(uid);
  console.log(`  Revocation tx: ${revokeTxHash}`);

  // Step H: Verify (should be INVALID - revoked)
  console.log("\n[H] Verifying after revocation...");
  result = await verifier.verifyPerk(uid);
  logResult("RESULT", result);

  console.log("\n=== Demo Complete ===\n");

  // Summary
  console.log("Summary:");
  console.log("  [B] After attestation:  valid=true  (balance sufficient)");
  console.log("  [D] After transfer:     valid=false (no balance)");
  console.log("  [F] After buyback:      valid=true  (balance restored)");
  console.log("  [H] After revocation:   valid=false (attestation revoked)");
}

main().catch((err) => {
  console.error("Demo failed:", err);
  process.exit(1);
});
