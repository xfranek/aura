import { Hono } from "hono";
import { eq, desc } from "drizzle-orm";
import { parseUnits, type Address, type Hex } from "viem";
import { db } from "../db";
import { users } from "../db/schema";
import { hashPassword, createToken } from "../lib/auth";
import { generateWallet, encryptKey } from "../lib/wallet";
import * as euler from "../lib/euler";
import * as bridge from "../lib/bridge";
import { deployments } from "../config/deployments";
import { processPayment } from "../services/payment";
import * as solana from "../lib/solana";
import {
  bootstrapDemoPerksState,
  enqueueInitialXperxSync,
  getUserPerksPayload,
  setDemoTokenBalance,
} from "../services/xperxSync";

export const demoRoutes = new Hono();

const DEMO_PORTFOLIO: Record<string, number> = {
  NVDA: 100,
  AAPL: 60,
  TSLA: 20,
  AMZN: 20,
  KO: 30,
  NFLX: 12,
  SPOT: 2,
};

demoRoutes.post("/setup", async (c) => {
  console.log("[demo] === SETTING UP DEMO USER ===");

  // 1. Create Euler wallet + Solana wallet
  const email = `demo-${Date.now()}@aura.xyz`;
  const password = "demo123";
  const { privateKey, address } = generateWallet();
  const encryptedKey = encryptKey(privateKey, process.env.JOSE_SECRET!);
  const solanaKp = solana.generateSolanaKeypair();

  const [user] = await db
    .insert(users)
    .values({
      email,
      passwordHash: hashPassword(password),
      walletAddress: address,
      walletEncryptedKey: encryptedKey,
      solanaAddress: solanaKp.publicKey,
      solanaSecretKey: solanaKp.secretKey,
    })
    .returning();

  console.log(`[demo] 1/6 user created: ${user.id} euler=${address} solana=${solanaKp.publicKey}`);

  let cardInfo = null;
  let finalState = null;
  let demoMode: "full_stack" | "synthetic_xperx" = "full_stack";

  try {
    // 2. Mint initial stock tokens
    for (const [symbol, amount] of Object.entries(DEMO_PORTFOLIO)) {
      const dep = deployments.tokens[symbol];
      if (!dep) continue;
      const mintAmount = parseUnits(amount.toString(), 18);
      await euler.mintToken(dep.token, address as Address, mintAmount);
      console.log(`[demo] 2/6 minted ${amount} ${symbol}`);
    }

    // 3. Deposit all tokens into Euler vaults as collateral
    for (const [symbol, amount] of Object.entries(DEMO_PORTFOLIO)) {
      const dep = deployments.tokens[symbol];
      if (!dep) continue;
      const depositAmount = parseUnits(amount.toString(), 18);
      await euler.enableCollateral(privateKey as Hex, dep.vault);
      await euler.depositToVault(
        privateKey as Hex,
        dep.token,
        dep.vault,
        depositAmount,
      );
      console.log(`[demo] 3/6 deposited ${amount} ${symbol} to vault`);
    }
    await euler.enableController(privateKey as Hex);

    // 4. Fund Solana wallet (SOL for gas + USDC for card spending)
    const state = await euler.getAccountState(address as Address);
    const usdcToFund = Math.min(state.availableBorrowUSD, await solana.getUsdcBalance());
    if (usdcToFund >= 1) {
      await solana.fundUserWallet(solanaKp.publicKey, usdcToFund);
      console.log(`[demo] 4/6 Solana wallet funded: $${usdcToFund.toFixed(2)} USDC`);
    } else {
      console.warn(`[demo] 4/6 skipped Solana funding — insufficient funder USDC`);
    }

    // 5. Issue Bridge card (non-custodial, linked to user's Solana wallet)
    try {
      try { await bridge.enableCards(); } catch { /* already enabled */ }

      const customer = await bridge.createCustomer({
        firstName: "Demo",
        lastName: "User",
        email,
        birthDate: "1990-01-15",
        ssn: "123-45-6789",
        address: {
          street: "123 Main St",
          city: "San Francisco",
          state: "CA",
          postalCode: "94105",
        },
      });

      await bridge.waitForApproval(customer.id);

      const card = await bridge.provisionCard(customer.id, solanaKp.publicKey);

      await db
        .update(users)
        .set({
          bridgeCustomerId: customer.id,
          bridgeCardAccountId: card.id,
        })
        .where(eq(users.id, user.id));

      cardInfo = {
        cardId: card.id,
        last4: card.card_details.last_4,
        expiry: card.card_details.expiry,
      };

      console.log(`[demo] 5/6 card issued: ${card.card_details.last_4}`);

      await new Promise((r) => setTimeout(r, 3000));
      const allowance = Math.min(state.availableBorrowUSD, usdcToFund);
      if (allowance >= 1) {
        const sig = await solana.approveBridgeDelegate(solanaKp.secretKey, allowance);
        console.log(`[demo] 6/6 Bridge delegate approved: $${allowance.toFixed(2)} tx=${sig}`);
      }
    } catch (err) {
      console.error("[demo] Bridge card setup failed:", err);
    }

    finalState = await euler.getAccountState(address as Address);
  } catch (err) {
    demoMode = "synthetic_xperx";
    console.warn("[demo] Falling back to synthetic xPerx holdings demo:", err);
    await bootstrapDemoPerksState(user.id);
  }

  const token = await createToken(user.id);
  if (!finalState) {
    finalState = {
      positions: [],
      totalValueUSD: 0,
      totalCollateralValueUSD: 0,
      totalDebtUSD: 0,
      netBalanceUSD: 0,
      availableBorrowUSD: 0,
    };
  }

  console.log("[demo] === DEMO SETUP COMPLETE ===");
  console.log(`[demo] email: ${email} / password: ${password}`);
  console.log(`[demo] euler wallet: ${address}`);
  console.log(`[demo] solana wallet: ${solanaKp.publicKey}`);
  console.log(`[demo] collateral: $${finalState.totalCollateralValueUSD.toFixed(2)}`);
  console.log(`[demo] borrow capacity: $${finalState.availableBorrowUSD.toFixed(2)}`);

  try {
    await enqueueInitialXperxSync(user.id);
  } catch (error) {
    console.error(`[demo] failed to enqueue xPerx sync for ${user.id}:`, error);
  }

  return c.json({
    token,
    demoMode,
    user: {
      id: user.id,
      email,
      password,
      walletAddress: address,
      solanaAddress: solanaKp.publicKey,
    },
    card: cardInfo,
    portfolio: finalState,
  });
});

demoRoutes.post("/perks/bootstrap", async (c) => {
  const { userId } = await c.req.json<{ userId?: string }>();
  let targetUserId = userId;

  if (!targetUserId) {
    const [latestUser] = await db
      .select({ id: users.id })
      .from(users)
      .orderBy(desc(users.createdAt))
      .limit(1);
    if (!latestUser) return c.json({ error: "No users exist" }, 400);
    targetUserId = latestUser.id;
  }

  await bootstrapDemoPerksState(targetUserId);
  const perks = await getUserPerksPayload(targetUserId);

  return c.json({
    ok: true,
    userId: targetUserId,
    perks,
  });
});

demoRoutes.post("/perks/transfer", async (c) => {
  const { userId, symbol = "TSLA", remainingAmount = 0 } = await c.req.json<{
    userId?: string;
    symbol?: "TSLA" | "AAPL";
    remainingAmount?: number;
  }>();

  let targetUserId = userId;
  if (!targetUserId) {
    const [latestUser] = await db
      .select({ id: users.id })
      .from(users)
      .orderBy(desc(users.createdAt))
      .limit(1);
    if (!latestUser) return c.json({ error: "No users exist" }, 400);
    targetUserId = latestUser.id;
  }

  const perks = await setDemoTokenBalance(
    targetUserId,
    symbol === "AAPL" ? "AAPL" : "TSLA",
    Number(remainingAmount)
  );

  return c.json({
    ok: true,
    userId: targetUserId,
    symbol,
    remainingAmount,
    perks,
  });
});

demoRoutes.post("/simulate", async (c) => {
  const { merchant, amount, userId } = await c.req.json<{
    merchant: string;
    amount: number;
    userId?: string;
  }>();

  let targetUserId = userId;
  if (!targetUserId) {
    const [latestUser] = await db
      .select({ id: users.id })
      .from(users)
      .orderBy(desc(users.createdAt))
      .limit(1);
    if (!latestUser) return c.json({ error: "No users exist" }, 400);
    targetUserId = latestUser.id;
  }

  console.log(
    `[demo] simulating payment: user=${targetUserId} merchant=${merchant} amount=$${amount}`,
  );

  const result = await processPayment({
    userId: targetUserId,
    merchant,
    amountUsd: amount,
    bridgeTransactionId: `sim_${Date.now()}`,
  });

  return c.json(result);
});
