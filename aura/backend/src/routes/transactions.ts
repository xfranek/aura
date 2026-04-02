import { Hono } from "hono";
import { eq, desc } from "drizzle-orm";
import { db } from "../db";
import { transactions } from "../db/schema";
import { authMiddleware, type AppEnv } from "../middleware/auth";

export const transactionRoutes = new Hono<AppEnv>();

transactionRoutes.use("*", authMiddleware);

transactionRoutes.get("/", async (c) => {
  const userId = c.get("userId") as string;
  const limit = Number(c.req.query("limit") ?? 50);
  const offset = Number(c.req.query("offset") ?? 0);

  const txs = await db
    .select()
    .from(transactions)
    .where(eq(transactions.userId, userId))
    .orderBy(desc(transactions.createdAt))
    .limit(limit)
    .offset(offset);

  return c.json({
    transactions: txs.map((tx) => ({
      id: tx.id,
      merchant: tx.merchant,
      amount: Number(tx.amountUsd) * -1,
      cashbackToken: tx.cashbackToken,
      cashbackAmount: tx.cashbackAmount ? Number(tx.cashbackAmount) : null,
      cashbackValueUSD: tx.cashbackValueUsd ? Number(tx.cashbackValueUsd) : null,
      debtAfter: tx.debtAfter ? Number(tx.debtAfter) : null,
      collateralValueAfter: tx.collateralValueAfter
        ? Number(tx.collateralValueAfter)
        : null,
      eulerBorrowTxHash: tx.eulerBorrowTxHash,
      eulerDepositTxHash: tx.eulerDepositTxHash,
      bridgeTransactionId: tx.bridgeTransactionId,
      timestamp: tx.createdAt,
    })),
  });
});
