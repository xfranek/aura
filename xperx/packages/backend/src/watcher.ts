/**
 * STANDALONE TRANSFER WATCHER — INK SEPOLIA ONLY
 *
 * Watches ERC-20 Transfer events via RPC polling (viem watchContractEvent)
 * and feeds them to the invalidation service for perk revocation/reactivation.
 *
 * INK mainnet: Do NOT run this. Use the Subsquid (SQD) pipe indexer instead,
 * which pushes events to POST /v1/internal/transfers.
 *
 * Run:    bun run watcher
 * Docker: the `watcher` service in docker-compose.yml
 */

import { env } from "./config/env";
import { ChainId, CHAIN_CONFIG } from "./config/chains";
import { SUPPORTED_TOKENS } from "./config/tokens";
import { db, sql } from "./db/client";
import { BalanceService } from "./services/balance/balance.service";
import { InkAdapter } from "./services/balance/adapters/ink.adapter";
import { EffectiveBalanceService } from "./services/balance/effective-balance.service";
import { EASService } from "./services/attestation/eas.service";
import { WebhookService } from "./services/webhook/webhook.service";
import { InvalidationService } from "./services/watcher/invalidation.service";
import { TransferWatcherService } from "./services/watcher/transfer-watcher.service";
import { createCacheStore } from "./services/cache/store";

const redis = createCacheStore(env.REDIS_URL);

const inkAdapter = new InkAdapter(ChainId.INK_SEPOLIA, env.RPC_URL);
const balanceService = new BalanceService(redis);
balanceService.registerAdapter(inkAdapter);
const effectiveBalanceService = new EffectiveBalanceService(env.RPC_URL);

const chainConfig = CHAIN_CONFIG[env.CHAIN_ID];
const easService = new EASService({
  easAddress: chainConfig.easAddress,
  schemaUID: chainConfig.schemaUID,
  resolverAddress: chainConfig.resolverAddress,
  signerPrivateKey: env.ATTESTATION_SIGNER_PRIVATE_KEY,
  rpcUrl: env.RPC_URL,
});

const webhookService = new WebhookService(db);
const invalidationService = new InvalidationService(
  db,
  balanceService,
  effectiveBalanceService,
  easService,
  webhookService
);

const trackedTokens = [...new Set(SUPPORTED_TOKENS.map((t) => t.address))];
const watcher = new TransferWatcherService(
  inkAdapter,
  invalidationService,
  trackedTokens
);

console.log("Starting transfer watcher...");
watcher.start();

process.on("SIGINT", async () => {
  console.log("\nStopping watcher...");
  watcher.stop();
  redis.disconnect();
  await sql.end();
  process.exit(0);
});

process.on("SIGTERM", async () => {
  console.log("\nStopping watcher...");
  watcher.stop();
  redis.disconnect();
  await sql.end();
  process.exit(0);
});
