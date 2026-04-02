import { Elysia, t } from "elysia";
import { eq } from "drizzle-orm";
import type { InvalidationService } from "../services/watcher/invalidation.service";
import type { ChainId } from "../services/balance/adapters/chain-adapter.interface";
import { env } from "../config/env";
import { unauthorized } from "../utils/errors";
import type { db as DbType } from "../db/client";
import { perks } from "../db/schema";

/**
 * Internal endpoints for transfer event ingestion.
 *
 * POST /internal/transfers is the INK MAINNET ingestion path — the Subsquid
 * (SQD) indexer watches on-chain Transfer events and pushes batches here.
 *
 * For INK Sepolia (testnet), the embedded RPC watcher (TransferWatcherService)
 * is used instead — it polls the chain directly via viem.
 */
export function internalRoutes(
  invalidationService: InvalidationService,
  db?: typeof DbType
) {
  const router = new Elysia({ prefix: "/internal" });

  if (db) {
    router.get("/demo-config", async ({ headers }) => {
      const secret = headers["x-webhook-secret"];
      if (secret !== env.BACKEND_WEBHOOK_SECRET) {
        throw unauthorized("Invalid webhook secret");
      }

      const allPerks = await db.query.perks.findMany({
        where: eq(perks.isActive, true),
      });

      return {
        perks: allPerks.map((p) => ({
          id: p.id,
          name: p.name,
          tokenAddress: p.tokenAddress,
          tokenSymbol: p.tokenSymbol,
          chain: p.chain,
          minBalance: p.minBalance.toString(),
          minHoldDays: p.minHoldDays,
        })),
      };
    });
  }

  return router.post(
    "/transfers",
    async ({ body, headers }) => {
      const secret = headers["x-webhook-secret"];
      if (secret !== env.BACKEND_WEBHOOK_SECRET) {
        throw unauthorized("Invalid webhook secret");
      }

      const { events } = body;

      // Process in background — don't block the response
      for (const event of events) {
        invalidationService
          .processTransfer({
            chain: Number(event.chain) as ChainId,
            tokenAddress: event.tokenAddress.toLowerCase() as `0x${string}`,
            from: event.from.toLowerCase() as `0x${string}`,
            to: event.to.toLowerCase() as `0x${string}`,
            amount: BigInt(event.amount),
            blockNumber: BigInt(event.blockNumber),
            transactionHash: event.transactionHash as `0x${string}`,
            logIndex: event.logIndex,
            timestamp: event.timestamp,
          })
          .catch((err: unknown) => {
            console.error(`Failed to process transfer: ${err}`);
          });
      }

      return { received: events.length };
    },
    {
      body: t.Object({
        events: t.Array(
          t.Object({
            chain: t.String(),
            tokenAddress: t.String(),
            from: t.String(),
            to: t.String(),
            amount: t.String(),
            blockNumber: t.Number(),
            transactionHash: t.String(),
            logIndex: t.Number(),
            timestamp: t.Number(),
          })
        ),
      }),
      detail: {
        tags: ["Internal"],
        summary: "Receive transfer events from SQD pipe",
      },
    }
  );
}
