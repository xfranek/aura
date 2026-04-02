import { Elysia } from "elysia";
import { swagger } from "@elysiajs/swagger";
import { env } from "./config/env";
import { ChainId, CHAIN_CONFIG } from "./config/chains";
import { SUPPORTED_TOKENS, buildTokenRegistry } from "./config/tokens";
import { AppError } from "./utils/errors";
import { db, sql } from "./db/client";
import { createCacheStore } from "./services/cache/store";

// Services
import { SiweService } from "./services/auth/siwe.service";
import { PartnerAuthService } from "./services/auth/partner-auth.service";
import { ClientAuthService } from "./services/auth/client-auth.service";
import { BalanceService } from "./services/balance/balance.service";
import { InkAdapter } from "./services/balance/adapters/ink.adapter";
import { EffectiveBalanceService } from "./services/balance/effective-balance.service";
import { EASService } from "./services/attestation/eas.service";
import { VerificationService } from "./services/attestation/verify";
import { PerksService } from "./services/perks/perks.service";
import { ClaimService } from "./services/perks/claim.service";
import { WebhookService } from "./services/webhook/webhook.service";
import { InvalidationService } from "./services/watcher/invalidation.service";
import { TransferWatcherService } from "./services/watcher/transfer-watcher.service";
import { VerificationSessionService } from "./services/verification/session.service";
import { ClientSyncService } from "./services/client/client-sync.service";

// Routes
import { authRoutes } from "./routes/auth.routes";
import { perksRoutes } from "./routes/perks.routes";
import { verifyRoutes } from "./routes/verify.routes";
import { partnerRoutes } from "./routes/partner.routes";
import { internalRoutes } from "./routes/internal.routes";
import { sessionRoutes } from "./routes/session.routes";
import { clientRoutes } from "./routes/client.routes";

// ─── Initialize Services ────────────────────────

const redis = createCacheStore(env.REDIS_URL);

// Chain adapter
const inkAdapter = new InkAdapter(ChainId.INK_SEPOLIA, env.RPC_URL);

// Balance service
const balanceService = new BalanceService(redis);
balanceService.registerAdapter(inkAdapter);
const effectiveBalanceService = new EffectiveBalanceService(env.RPC_URL);

// EAS service
const chainConfig = CHAIN_CONFIG[env.CHAIN_ID];
const easService = new EASService({
  easAddress: chainConfig.easAddress,
  schemaUID: chainConfig.schemaUID,
  resolverAddress: chainConfig.resolverAddress,
  signerPrivateKey: env.ATTESTATION_SIGNER_PRIVATE_KEY,
  rpcUrl: env.RPC_URL,
});

// Token registry for verification
const tokenRegistry = buildTokenRegistry();

// Verification service
const verificationService = new VerificationService(
  db,
  env.CHAIN_ID,
  easService,
  tokenRegistry,
  effectiveBalanceService
);

// Webhook service
const webhookService = new WebhookService(db);

// Auth services
const siweService = new SiweService(redis, db);
const partnerAuthService = new PartnerAuthService(db);
const clientAuthService = new ClientAuthService(db);

// Business services
const perksService = new PerksService(db, balanceService);
const claimService = new ClaimService(
  db,
  balanceService,
  easService,
  webhookService
);
// Invalidation engine
const invalidationService = new InvalidationService(
  db,
  balanceService,
  effectiveBalanceService,
  easService,
  webhookService
);
const clientSyncService = new ClientSyncService(
  db,
  perksService,
  claimService,
  easService,
  webhookService,
  verificationService
);

// Verification session service
const sessionService = new VerificationSessionService(
  db,
  redis,
  claimService,
  perksService
);

// ─── Transfer Watcher (INK Sepolia only) ────────
// RPC-based watcher for testnet. On INK mainnet, transfer events arrive
// via Subsquid indexer → POST /v1/internal/transfers instead.
// Set DISABLE_EMBEDDED_WATCHER=true when using the SQD pipe (INK mainnet).
const trackedTokens = [...new Set(SUPPORTED_TOKENS.map((t) => t.address))];
const transferWatcher = new TransferWatcherService(
  inkAdapter,
  invalidationService,
  trackedTokens
);

// ─── Create App ─────────────────────────────────

const app = new Elysia()
  .onError(({ error, set }) => {
    const err = error as unknown as Error;
    const appErr = err as unknown as AppError;
    if (appErr.name === "AppError" && appErr.statusCode) {
      set.status = appErr.statusCode;
      return {
        error: {
          code: appErr.code,
          message: appErr.message,
          ...(appErr.details ? { details: appErr.details } : {}),
        },
      };
    }
    console.error("Unhandled error:", err);
    set.status = 500;
    return {
      error: { code: "INTERNAL_ERROR", message: "An unexpected error occurred" },
    };
  })
  .use(
    swagger({
      documentation: {
        info: {
          title: "xPerx API",
          version: "0.1.0",
          description:
            "Backend for xStock-based shareholder perks — claims, verification, and partner integration.",
        },
        tags: [
          {
            name: "Auth",
            description: "User wallet auth (SIWE) and partner API key auth",
          },
          {
            name: "Perks",
            description: "Perk catalog, eligibility, and claims",
          },
          {
            name: "Verify",
            description: "Attestation verification",
          },
          {
            name: "Partners",
            description:
              "Partner self-registration, webhook config, and perk creation",
          },
          {
            name: "Clients",
            description:
              "Neobank/backend integrations for wallet sync, holdings sync, and perk progress",
          },
          {
            name: "Internal",
            description: "Internal endpoints for SQD pipe transfer events",
          },
        ],
      },
    })
  )
  .get("/health", () => ({
    status: "ok",
    timestamp: new Date().toISOString(),
  }))
  .group("/v1", (app) =>
    app
      .use(authRoutes(siweService, partnerAuthService))
      .use(perksRoutes(perksService, claimService, partnerAuthService))
      .use(verifyRoutes(verificationService, partnerAuthService))
      .use(partnerRoutes(db, partnerAuthService, webhookService, easService))
      .use(clientRoutes(clientSyncService, partnerAuthService, clientAuthService))
      .use(internalRoutes(invalidationService, db))
      .use(sessionRoutes(sessionService, partnerAuthService))
  )
  .listen({
    port: env.APP_PORT,
    hostname: env.APP_HOST,
  });

// ─── Background Tasks ───────────────────────────

// Webhook retry processor - every 30 seconds
const webhookRetryInterval = setInterval(
  () => webhookService.processRetries().catch(console.error),
  30_000
);

// Session expiry cleanup - every 60 seconds
const sessionExpiryInterval = setInterval(
  () => sessionService.expireStale().catch(console.error),
  60_000
);

// Start embedded RPC watcher (INK Sepolia only).
// On INK mainnet, this is always disabled — Subsquid handles event ingestion.
if (!env.DISABLE_EMBEDDED_WATCHER) {
  transferWatcher.start();
}

// ─── Startup ────────────────────────────────────

console.log(`xPerx API running at http://${env.APP_HOST}:${env.APP_PORT}`);
console.log(`Swagger docs at http://localhost:${env.APP_PORT}/swagger`);

// ─── Graceful Shutdown ──────────────────────────

process.on("SIGINT", async () => {
  console.log("\nShutting down...");
  clearInterval(webhookRetryInterval);
  transferWatcher.stop();
  redis.disconnect();
  await sql.end();
  process.exit(0);
});

process.on("SIGTERM", async () => {
  console.log("\nShutting down...");
  clearInterval(webhookRetryInterval);
  transferWatcher.stop();
  redis.disconnect();
  await sql.end();
  process.exit(0);
});

export type App = typeof app;
