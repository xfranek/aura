import { Hono } from "hono";
import { eq, desc } from "drizzle-orm";
import type { Address, Hex } from "viem";
import { parseUnits, formatUnits } from "viem";
import { db } from "../db";
import { users, transactions } from "../db/schema";
import * as euler from "../lib/euler";
import { authMiddleware, type AppEnv } from "../middleware/auth";
import { decryptKey } from "../lib/wallet";
import { deployments } from "../config/deployments";
import { enqueueHoldingsXperxSync } from "../services/xperxSync";

export const portfolioRoutes = new Hono<AppEnv>();

portfolioRoutes.use("*", authMiddleware);

portfolioRoutes.get("/", async (c) => {
  const userId = c.get("userId") as string;

  const [user] = await db
    .select()
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!user) return c.json({ error: "User not found" }, 404);

  let state: Awaited<ReturnType<typeof euler.getAccountState>>;
  try {
    state = await euler.getAccountState(user.walletAddress as Address);
  } catch (e) {
    console.error(`[portfolio] getAccountState failed for user=${userId}`, (e as Error).message);
    state = {
      positions: [],
      totalValueUSD: 0,
      totalCollateralValueUSD: 0,
      totalDebtUSD: 0,
      netBalanceUSD: 0,
      availableBorrowUSD: 0,
    };
  }

  const recentTxs = await db
    .select()
    .from(transactions)
    .where(eq(transactions.userId, userId))
    .orderBy(desc(transactions.createdAt))
    .limit(20);

  // Read USDC wallet balance (cash not yet deposited to vault)
  let cashBalance = 0;
  try {
    const usdcRaw = await euler.getTokenBalance(
      deployments.usdcToken as Address,
      user.walletAddress as Address,
    );
    cashBalance = Number(formatUnits(usdcRaw, 6));
  } catch (e) {
    console.error(`[portfolio] USDC balance read failed:`, (e as Error).message);
  }

  return c.json({
    totalValueUSD: (state.totalValueUSD ?? 0) + cashBalance,
    totalCollateralValueUSD: state.totalCollateralValueUSD,
    totalDebtUSD: state.totalDebtUSD,
    netBalanceUSD: state.netBalanceUSD,
    availableBorrowUSD: state.availableBorrowUSD,
    cashBalance,
    positions: state.positions,
    recentTransactions: recentTxs.map((tx) => ({
      id: tx.id,
      merchant: tx.merchant,
      amount: Number(tx.amountUsd) * -1,
      cashbackToken: tx.cashbackToken,
      cashbackAmount: tx.cashbackAmount ? Number(tx.cashbackAmount) : null,
      cashbackValueUSD: tx.cashbackValueUsd ? Number(tx.cashbackValueUsd) : null,
      eulerTxHash: tx.eulerBorrowTxHash,
      timestamp: tx.createdAt,
    })),
  });
});

// Deposit cash (mock Apple Pay) — mints USDC to user's wallet
portfolioRoutes.post("/deposit/cash", async (c) => {
  const userId = c.get("userId") as string;
  const { amount } = await c.req.json<{ amount: number }>();

  if (!amount || amount <= 0) return c.json({ error: "Invalid amount" }, 400);

  const [user] = await db
    .select()
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!user) return c.json({ error: "User not found" }, 404);

  const mintAmount = parseUnits(amount.toFixed(6), 6);

  console.log(`[deposit/cash] minting $${amount} USDC to ${user.walletAddress} for user=${userId}`);

  const txHash = await euler.mintToken(
    deployments.usdcToken as Address,
    user.walletAddress as Address,
    mintAmount,
  );

  console.log(`[deposit/cash] minted tx=${txHash}`);

  return c.json({ txHash, amount, token: "USDC" });
});

// Buy stock — swap USDC for stock token (transfer USDC to operator, mint stock to user)
portfolioRoutes.post("/buy", async (c) => {
  const userId = c.get("userId") as string;
  const { token, amountUsd } = await c.req.json<{ token: string; amountUsd: number }>();

  if (!amountUsd || amountUsd <= 0) return c.json({ error: "Invalid amount" }, 400);

  const dep = deployments.tokens[token] ?? deployments.tokens[`${token}x`];
  if (!dep) return c.json({ error: `Unknown token: ${token}` }, 400);

  const [user] = await db
    .select()
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!user) return c.json({ error: "User not found" }, 404);

  const userAddress = user.walletAddress as Address;
  const privateKey = decryptKey(
    user.walletEncryptedKey,
    process.env.JOSE_SECRET!,
  ) as Hex;

  // Check USDC balance
  const usdcBalance = await euler.getTokenBalance(
    deployments.usdcToken as Address,
    userAddress,
  );
  const usdcNeeded = parseUnits(amountUsd.toFixed(2), 6);
  if (usdcBalance < usdcNeeded) {
    return c.json({ error: "Insufficient USDC balance" }, 400);
  }

  // Get stock price from oracle
  let priceUsd = 0;
  const priceRaw = await euler.getPrice(dep.token, deployments.usdcToken as Address);
  console.log(`[buy] oracle returned priceRaw=${priceRaw} for ${token}`);
  if (priceRaw > 0n) {
    priceUsd = Number(formatUnits(priceRaw, 6));
    console.log(`[buy] formatUnits(${priceRaw}, 6) = ${priceUsd}`);
    console.log(`[buy] oracle price for ${token}: $${priceUsd}`);
  } else {
    // Fallback to configured feed price
    priceUsd = Number(dep.price) / 1e8;
    console.log(`[buy] fallback price for ${token}: $${priceUsd}`);
  }

  if (priceUsd <= 0) return c.json({ error: "Cannot determine stock price" }, 400);

  const sharesAmount = amountUsd / priceUsd;
  const mintAmount = parseUnits(sharesAmount.toFixed(18), 18);

  console.log(`[buy] user=${userId} wallet=${userAddress} buying ${sharesAmount.toFixed(4)} ${token} for $${amountUsd} (price=$${priceUsd.toFixed(2)})`);

  // 1. Burn USDC — user transfers to operator via 7702 batched tx
  try {
    const burnTx = await euler.transferFromUser(
      privateKey,
      deployments.usdcToken as Address,
      deployments.operator as Address,
      usdcNeeded,
    );
    console.log(`[buy] USDC burned tx=${burnTx}`);
  } catch (e) {
    console.error(`[buy] USDC transfer failed:`, (e as Error).message);
    return c.json({ error: "Payment failed — USDC transfer reverted" }, 500);
  }

  // 2. Mint stock token to user
  const mintTx = await euler.mintToken(
    dep.token,
    userAddress,
    mintAmount,
  );

  console.log(`[buy] stock minted tx=${mintTx}`);

  try {
    await enqueueHoldingsXperxSync(userId);
  } catch (error) {
    console.error(`[buy] failed to enqueue xPerx holdings sync for ${userId}:`, error);
  }

  return c.json({
    token,
    amountUsd,
    shares: sharesAmount,
    priceUsd,
    mintTxHash: mintTx,
  });
});

// Sell stock — burn stock tokens from user wallet, mint USDC back
portfolioRoutes.post("/sell", async (c) => {
  const userId = c.get("userId") as string;
  const { token, shares } = await c.req.json<{ token: string; shares?: number }>();

  const dep = deployments.tokens[token] ?? deployments.tokens[`${token}x`];
  if (!dep) return c.json({ error: `Unknown token: ${token}` }, 400);

  const [user] = await db
    .select()
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!user) return c.json({ error: "User not found" }, 404);

  const userAddress = user.walletAddress as Address;
  const privateKey = decryptKey(
    user.walletEncryptedKey,
    process.env.JOSE_SECRET!,
  ) as Hex;

  // Determine how many shares to sell
  const walletBalance = await euler.getTokenBalance(dep.token, userAddress);
  if (walletBalance === 0n) {
    return c.json({ error: "No tokens in wallet to sell" }, 400);
  }

  const sellAmount = shares
    ? parseUnits(shares.toFixed(18), 18)
    : walletBalance; // sell all if no amount specified

  if (sellAmount > walletBalance) {
    return c.json({ error: "Insufficient wallet balance" }, 400);
  }

  // Get stock price from oracle
  let priceUsd = 0;
  const priceRaw = await euler.getPrice(dep.token, deployments.usdcToken as Address);
  if (priceRaw > 0n) {
    priceUsd = Number(formatUnits(priceRaw, 6));
  } else {
    priceUsd = Number(dep.price) / 1e8;
  }
  if (priceUsd <= 0) return c.json({ error: "Cannot determine stock price" }, 400);

  const sharesFloat = Number(formatUnits(sellAmount, 18));
  const usdcAmount = sharesFloat * priceUsd;
  const usdcMint = parseUnits(usdcAmount.toFixed(6), 6);

  console.log(`[sell] user=${userId} selling ${sharesFloat.toFixed(4)} ${token} for $${usdcAmount.toFixed(2)} (price=$${priceUsd.toFixed(2)})`);

  // 1. Burn stock tokens — user transfers to operator
  try {
    const burnTx = await euler.transferFromUser(
      privateKey,
      dep.token,
      deployments.operator as Address,
      sellAmount,
    );
    console.log(`[sell] stock burned tx=${burnTx}`);
  } catch (e) {
    console.error(`[sell] stock transfer failed:`, (e as Error).message);
    return c.json({ error: "Failed to transfer stock tokens" }, 500);
  }

  // 2. Mint USDC back to user
  const mintTx = await euler.mintToken(
    deployments.usdcToken as Address,
    userAddress,
    usdcMint,
  );
  console.log(`[sell] USDC minted tx=${mintTx}`);

  try {
    await enqueueHoldingsXperxSync(userId);
  } catch (error) {
    console.error(`[sell] failed to enqueue xPerx holdings sync for ${userId}:`, error);
  }

  return c.json({
    token,
    shares: sharesFloat,
    amountUsd: usdcAmount,
    priceUsd,
    mintTxHash: mintTx,
  });
});

// Deposit wallet tokens into Euler vault as collateral
portfolioRoutes.post("/deposit", async (c) => {
  const userId = c.get("userId") as string;
  const { token } = await c.req.json<{ token: string }>();

  const dep = deployments.tokens[token] ?? deployments.tokens[`${token}x`];
  if (!dep) return c.json({ error: `Unknown token: ${token}` }, 400);

  const [user] = await db
    .select()
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!user) return c.json({ error: "User not found" }, 404);

  const privateKey = decryptKey(
    user.walletEncryptedKey,
    process.env.JOSE_SECRET!,
  ) as Hex;

  // Get wallet balance
  const walletBalance = await euler.getTokenBalance(
    dep.token,
    user.walletAddress as Address,
  );
  if (walletBalance === 0n) {
    return c.json({ error: "No tokens in wallet" }, 400);
  }

  console.log(`[portfolio] depositing ${token} balance=${walletBalance} for user=${userId}`);

  // Deposit all wallet tokens into vault
  const txHash = await euler.depositToVault(
    privateKey,
    dep.token,
    dep.vault,
    walletBalance,
  );

  // Enable as collateral + controller for borrowing
  try {
    await euler.enableCollateral(privateKey, dep.vault);
    await euler.enableController(privateKey);
  } catch (e) {
    // May already be enabled — that's fine
    console.log(`[portfolio] enableCollateral/Controller ${token}: ${(e as Error).message}`);
  }

  try {
    await enqueueHoldingsXperxSync(userId);
  } catch (error) {
    console.error(`[portfolio] failed to enqueue xPerx holdings sync for ${userId}:`, error);
  }

  return c.json({ txHash, token, amount: walletBalance.toString() });
});
