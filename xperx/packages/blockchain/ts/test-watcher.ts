import { ethers } from "ethers";
import { TransferWatcher } from "./watcher.js";

// INK Sepolia config
const RPC_URL = "https://rpc-gel-sepolia.inkonchain.com";
const PRIVATE_KEY =
  "0x777e96be281652c1bce3af8392b9df53076e9ac7d7b4744201ed87ae38f63028";
const ACCOUNT_2 = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8"; // random receiver

// Minimal ERC20 bytecode + ABI (MockXStock)
const MOCK_ABI = [
  "constructor(string name_, string symbol_, uint8 decimals_)",
  "function mint(address to, uint256 amount)",
  "function transfer(address to, uint256 amount) returns (bool)",
  "function balanceOf(address) view returns (uint256)",
];

async function main() {
  const provider = new ethers.JsonRpcProvider(RPC_URL);
  const wallet = new ethers.Wallet(PRIVATE_KEY, provider);
  const address = await wallet.getAddress();

  console.log("=== xPerx Transfer Watcher — Live Test on INK Sepolia ===\n");
  console.log(`Wallet:  ${address}`);

  const balance = await provider.getBalance(address);
  console.log(`Balance: ${ethers.formatEther(balance)} ETH`);

  if (balance === 0n) {
    console.error("No ETH for gas! Fund wallet first.");
    process.exit(1);
  }

  // Step 1: Deploy ERC20
  console.log("\n[1] Deploying test ERC20 on INK Sepolia...");

  // Read compiled artifact
  const fs = await import("fs");
  const artifact = JSON.parse(
    fs.readFileSync("out/MockXStock.sol/MockXStock.json", "utf-8")
  );

  const factory = new ethers.ContractFactory(
    artifact.abi,
    artifact.bytecode.object,
    wallet
  );

  const token = await factory.deploy("Test Token", "TEST", 18);
  await token.waitForDeployment();
  const tokenAddr = await token.getAddress();
  console.log(`  Token deployed at: ${tokenAddr}`);

  // Step 2: Mint tokens
  console.log("\n[2] Minting 1000 TEST tokens...");
  const mintTx = await (token as any).mint(address, ethers.parseEther("1000"));
  await mintTx.wait();
  console.log(`  Minted. Balance: ${ethers.formatEther(await (token as any).balanceOf(address))} TEST`);

  // Step 3: Start watcher
  console.log("\n[3] Starting Transfer watcher...");

  let transferDetectedResolve: () => void;
  const transferDetected = new Promise<void>(
    (resolve) => (transferDetectedResolve = resolve)
  );

  let txSentAt = 0;

  const watcher = new TransferWatcher({
    rpcUrl: RPC_URL,
    tokenAddresses: [tokenAddr],
    pollIntervalMs: 500, // aggressive polling for test
    onTransfer: async (event) => {
      const latency = event.detectedAt - txSentAt;
      console.log(`\n  *** TRANSFER DETECTED ***`);
      console.log(`  From:      ${event.from}`);
      console.log(`  To:        ${event.to}`);
      console.log(`  Amount:    ${ethers.formatEther(event.amount)} TEST`);
      console.log(`  Block:     ${event.blockNumber}`);
      console.log(`  Tx:        ${event.txHash}`);
      console.log(`  Latency:   ${latency}ms (from tx send to detection)`);
      transferDetectedResolve();
    },
  });

  await watcher.start();

  // Step 4: Transfer tokens (trigger the watcher)
  console.log("\n[4] Sending 100 TEST tokens to trigger watcher...");
  txSentAt = Date.now();
  console.log(`  Tx sent at: ${new Date(txSentAt).toISOString()}`);

  const transferTx = await (token as any).transfer(
    ACCOUNT_2,
    ethers.parseEther("100")
  );
  const receipt = await transferTx.wait();
  console.log(`  Tx confirmed in block ${receipt.blockNumber}`);
  console.log(`  Tx hash: ${transferTx.hash}`);

  // Wait for watcher to detect it
  console.log("\n[5] Waiting for watcher to detect the transfer...");

  const timeout = setTimeout(() => {
    console.error("  TIMEOUT: Watcher did not detect transfer within 30s");
    watcher.stop();
    process.exit(1);
  }, 30000);

  await transferDetected;
  clearTimeout(timeout);

  // Step 6: Check balances
  console.log("\n[6] Final balances:");
  const senderBal = await (token as any).balanceOf(address);
  const receiverBal = await (token as any).balanceOf(ACCOUNT_2);
  console.log(`  Sender:   ${ethers.formatEther(senderBal)} TEST`);
  console.log(`  Receiver: ${ethers.formatEther(receiverBal)} TEST`);

  watcher.stop();

  console.log("\n=== Test Complete ===");
  console.log("The watcher successfully detected the transfer on INK Sepolia.");
}

main().catch((err) => {
  console.error("Test failed:", err);
  process.exit(1);
});
