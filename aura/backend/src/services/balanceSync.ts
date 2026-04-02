import { db } from "../db";
import { users } from "../db/schema";
import { isNotNull } from "drizzle-orm";
import * as euler from "../lib/euler";
import * as solana from "../lib/solana";
import type { Address } from "viem";

/**
 * Sync Bridge card spending limit for a single user.
 * Non-custodial flow: update SPL delegate allowance to match Euler borrow capacity.
 * Bridge pulls USDC from the user's Solana wallet at authorization time.
 */
export async function syncUserBalance(user: {
  walletAddress: string;
  solanaAddress: string;
  solanaSecretKey: string;
}) {
  const state = await euler.getAccountState(user.walletAddress as Address);
  const targetUsd = state.availableBorrowUSD;

  if (targetUsd < 1) {
    console.log(`[balanceSync] user=${user.solanaAddress} skipped (no borrow capacity)`);
    return;
  }

  // Fund user's Solana wallet from admin funder if USDC balance is below target
  const usdcOnWallet = await solana.getUsdcBalance(user.solanaAddress);
  if (usdcOnWallet < targetUsd) {
    const funderBalance = await solana.getUsdcBalance();
    const topUp = Math.min(targetUsd - usdcOnWallet, funderBalance);
    if (topUp >= 1) {
      await solana.fundUserWallet(user.solanaAddress, topUp);
      console.log(`[balanceSync] user=${user.solanaAddress} funded $${topUp.toFixed(2)} USDC`);
    } else {
      console.log(`[balanceSync] user=${user.solanaAddress} funder low ($${funderBalance.toFixed(2)})`);
    }
  }

  // Update delegate allowance to match borrow capacity
  const currentBalance = await solana.getUsdcBalance(user.solanaAddress);
  const allowance = Math.min(targetUsd, currentBalance);
  if (allowance >= 1) {
    const sig = await solana.updateDelegateAllowance(
      user.solanaSecretKey,
      allowance,
    );
    console.log(
      `[balanceSync] user=${user.solanaAddress} allowance=$${allowance.toFixed(2)} tx=${sig}`,
    );
  }
}

/** Batch sync all users with Bridge cards */
export async function syncAllBalances() {
  const usersWithCards = await db
    .select({
      walletAddress: users.walletAddress,
      solanaAddress: users.solanaAddress,
      solanaSecretKey: users.solanaSecretKey,
    })
    .from(users)
    .where(isNotNull(users.bridgeCardAccountId));

  console.log(`[balanceSync] syncing ${usersWithCards.length} users`);

  for (const user of usersWithCards) {
    if (!user.solanaSecretKey || !user.solanaAddress) continue;
    try {
      await syncUserBalance(user as {
        walletAddress: string;
        solanaAddress: string;
        solanaSecretKey: string;
      });
    } catch (err) {
      console.error(`[balanceSync] failed for ${user.walletAddress}:`, err);
    }
    // Small delay between users to avoid RPC rate limits
    await new Promise((r) => setTimeout(r, 2000));
  }
}

/** Start periodic balance sync (every N ms) */
export function startBalanceSyncLoop(intervalMs = 5 * 60 * 1000) {
  console.log(
    `[balanceSync] starting periodic sync every ${intervalMs / 1000}s`,
  );
  setInterval(syncAllBalances, intervalMs);
}
