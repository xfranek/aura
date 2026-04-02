import { eq } from "drizzle-orm";
import { parseUnits, formatUnits, type Hex, type Address } from "viem";
import { db } from "../db";
import { users, transactions, perkUnlocks } from "../db/schema";
import { decryptKey } from "../lib/wallet";
import * as euler from "../lib/euler";
import { calculateCashback } from "./cashback";
import { checkPerks } from "./perks";
import { deployments } from "../config/deployments";
import { MERCHANTS, normalizeMerchant } from "../config/merchants";
import { broadcast } from "../lib/ws";
import * as solana from "../lib/solana";
import { enqueueHoldingsXperxSync, toXperxSymbol } from "./xperxSync";
import { checkoutVerify, isXperxConfigured, XPERX_CHAIN_ID } from "../lib/xperx";

export interface PaymentInput {
  userId: string;
  merchant: string;
  amountUsd: number;
  bridgeTransactionId?: string;
}

export interface PaymentResult {
  transactionId: string;
  merchant: string;
  amountUsd: number;
  cashback: {
    token: string;
    amount: number;
    valueUsd: number;
  } | null;
  debtAfter: number;
  collateralValueAfter: number;
  perksUnlocked: string[];
  eulerBorrowTxHash: string | null;
  eulerDepositTxHash: string | null;
}

export async function processPayment(
  input: PaymentInput,
): Promise<PaymentResult> {
  const { userId, merchant, amountUsd, bridgeTransactionId } = input;

  console.log(
    `[payment] processing: user=${userId} merchant=${merchant} amount=$${amountUsd}`,
  );

  // Load user
  const [user] = await db
    .select()
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!user) throw new Error(`User ${userId} not found`);

  const userKey = decryptKey(
    user.walletEncryptedKey,
    process.env.JOSE_SECRET!,
  ) as Hex;
  const userAddress = user.walletAddress as Address;

  // STEP 1: Borrow USDC from Euler against collateral
  let borrowTxHash: string | null = null;
  try {
    borrowTxHash = await euler.borrowUSDC(userKey, amountUsd);
    console.log(`[payment] step 1: borrow ${amountUsd} USDC → ${borrowTxHash}`);
  } catch (err) {
    console.error(`[payment] borrow failed:`, (err as Error).shortMessage || (err as Error).message);
    throw new Error(`Borrow failed for user ${userId}: ${(err as Error).message}`);
  }

  // STEP 2: Transfer borrowed USDC to operator (payment for the card tx)
  let paymentTxHash: string | null = null;
  if (borrowTxHash) {
    try {
      paymentTxHash = await euler.transferFromUser(
        userKey,
        deployments.usdcToken as Address,
        deployments.operator as Address,
        parseUnits(amountUsd.toFixed(6), 6),
      );
      console.log(`[payment] step 2: sent $${amountUsd} USDC to operator → ${paymentTxHash}`);
    } catch (err) {
      console.error(`[payment] USDC transfer to operator failed:`, (err as Error).shortMessage || (err as Error).message);
    }
  }

  // STEP 3: Calculate + mint cashback to user's wallet (no vault deposit)
  let cashback: { token: string; amount: number; valueUsd: number } | null = null;

  const tokenPrices: Record<string, number> = {};
  const key = normalizeMerchant(merchant);
  if (key) {
    const cbToken = MERCHANTS[key].token;
    const cbDep = deployments.tokens[cbToken];
    if (cbDep) {
      try {
        const priceRaw = await euler.getPrice(cbDep.token, deployments.usdcToken);
        tokenPrices[cbToken] = Number(formatUnits(priceRaw, 6));
      } catch {
        tokenPrices[cbToken] = Number(cbDep.price) / 1e8;
      }
    }
  }

  // CLO: check xPerx attestation for cashback override
  let cloRateOverride: number | undefined;
  if (key && isXperxConfigured()) {
    try {
      const cloResult = await checkoutVerify({
        walletAddress: userAddress,
        chain: XPERX_CHAIN_ID,
        tokenSymbol: toXperxSymbol(MERCHANTS[key].token),
      });
      if (cloResult.eligible && cloResult.benefit?.type === "cashback") {
        cloRateOverride = parseFloat(cloResult.benefit.value) / 100;
        console.log(
          `[payment] CLO active: ${MERCHANTS[key].token} ${cloResult.benefit.value}% cashback (attestation=${cloResult.attestationUid})`
        );
      }
    } catch (err) {
      console.error(`[payment] CLO check failed, using default rate:`, (err as Error).message);
    }
  }

  const cashbackResult = calculateCashback(merchant, amountUsd, tokenPrices, cloRateOverride);

  if (cashbackResult) {
    const tokenDep = deployments.tokens[cashbackResult.token];
    if (tokenDep) {
      const mintAmount = parseUnits(cashbackResult.amount.toFixed(18), 18);
      try {
        await euler.mintToken(tokenDep.token, userAddress, mintAmount);
        console.log(`[payment] step 3: minted ${cashbackResult.amount} ${cashbackResult.token} to wallet`);
      } catch (err) {
        console.error(`[payment] cashback mint failed:`, (err as Error).shortMessage || (err as Error).message);
      }

      cashback = {
        token: cashbackResult.token,
        amount: cashbackResult.amount,
        valueUsd: cashbackResult.valueUsd,
      };
    }
  }

  // STEP 4: Check perk thresholds based on wallet balance
  const perksUnlocked: string[] = [];
  if (cashback) {
    try {
      const cbDep = deployments.tokens[cashback.token];
      if (cbDep) {
        const walletRaw = await euler.getTokenBalance(cbDep.token, userAddress);
        const balances: Record<string, number> = { [cashback.token]: Number(formatUnits(walletRaw, 18)) };

        const existingUnlocks = await db
          .select({ tokenSymbol: perkUnlocks.tokenSymbol })
          .from(perkUnlocks)
          .where(eq(perkUnlocks.userId, userId));
        const previouslyUnlocked = new Set(existingUnlocks.map((u) => u.tokenSymbol));

        const perkStatuses = checkPerks(balances, previouslyUnlocked);
        for (const perk of perkStatuses) {
          if (perk.newlyUnlocked) {
            await db.insert(perkUnlocks).values({
              userId,
              tokenSymbol: perk.token,
              threshold: perk.threshold.toString(),
              balanceAtUnlock: perk.currentBalance.toString(),
            });
            perksUnlocked.push(perk.token);
            console.log(`[payment] step 4: perk unlocked! ${perk.token} (${perk.name})`);
          }
        }
      }
    } catch (err) {
      console.error(`[payment] perk check failed:`, (err as Error).message);
    }
  }

  const debtAfter = amountUsd;
  const collateralValueAfter = cashback ? cashback.valueUsd : 0;

  const [tx] = await db
    .insert(transactions)
    .values({
      userId,
      merchant,
      amountUsd: amountUsd.toFixed(2),
      cashbackToken: cashback?.token ?? null,
      cashbackAmount: cashback?.amount.toString() ?? null,
      cashbackValueUsd: cashback?.valueUsd.toFixed(2) ?? null,
      debtAfter: debtAfter.toFixed(2),
      collateralValueAfter: collateralValueAfter.toFixed(2),
      eulerBorrowTxHash: borrowTxHash,
      eulerDepositTxHash: paymentTxHash,
      bridgeTransactionId: bridgeTransactionId ?? null,
    })
    .returning({ id: transactions.id });

  const result: PaymentResult = {
    transactionId: tx.id,
    merchant,
    amountUsd,
    cashback,
    debtAfter,
    collateralValueAfter,
    perksUnlocked,
    eulerBorrowTxHash: borrowTxHash,
    eulerDepositTxHash: paymentTxHash,
  };

  // STEP 8: Push update to React Native app via WebSocket
  broadcast(userId, {
    type: "payment",
    data: result,
  });

  console.log(
    `[payment] complete: tx=${tx.id} cashback=${cashback?.token ?? "none"} perks=${perksUnlocked.join(",") || "none"}`,
  );

  try {
    await enqueueHoldingsXperxSync(userId);
  } catch (error) {
    console.error(`[payment] failed to enqueue xPerx holdings sync for ${userId}:`, error);
  }

  return result;
}
