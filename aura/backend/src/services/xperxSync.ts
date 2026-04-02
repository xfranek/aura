import { and, asc, eq, lte, or } from "drizzle-orm";
import { formatUnits, parseUnits, type Address } from "viem";
import { db } from "../db";
import { users, xperxSyncJobs } from "../db/schema";
import * as euler from "../lib/euler";
import { deployments } from "../config/deployments";
import {
  XPERX_CHAIN_ID,
  fetchXperxCatalog,
  fetchXperxProgress,
  isXperxConfigured,
  syncXperxHoldings,
  syncXperxUser,
  type XperxCatalogPerk,
  type XperxProgressPerk,
} from "../lib/xperx";

type XperxSyncJobType = "sync_user" | "sync_holdings";
type UserRow = typeof users.$inferSelect;
type SyncJobRow = typeof xperxSyncJobs.$inferSelect;
type DemoSymbol = "TSLA" | "AAPL";

type DemoPositionState = {
  symbol: DemoSymbol;
  tokenAddress: `0x${string}`;
  vaultAddress: `0x${string}`;
  walletBalance: string;
  vaultBalance: string;
  effectiveBalance: string;
  balanceMethod: "sharesOf";
};

type DemoState = {
  mode: "synthetic_xperx";
  positions: DemoPositionState[];
};

let processing = false;

export async function enqueueInitialXperxSync(userId: string) {
  await enqueueXperxSyncJob(userId, "sync_user");
  await enqueueXperxSyncJob(userId, "sync_holdings");
}

export async function enqueueHoldingsXperxSync(userId: string) {
  await enqueueXperxSyncJob(userId, "sync_holdings");
}

export async function bootstrapDemoPerksState(userId: string) {
  const user = await getUserOrThrow(userId);
  const initialState: DemoState = {
    mode: "synthetic_xperx",
    positions: [buildDemoPosition("TSLA", 20)],
  };
  const steadyState: DemoState = {
    mode: "synthetic_xperx",
    positions: [
      buildDemoPosition("TSLA", 20),
      buildDemoPosition("AAPL", 60),
    ],
  };

  await db
    .update(users)
    .set({
      xperxDemoState: JSON.stringify(steadyState),
    })
    .where(eq(users.id, user.id));

  await syncUserToXperx(user);
  await syncDemoStateToXperx(user, initialState, Date.now() - 4 * 24 * 60 * 60 * 1000);
  await syncDemoStateToXperx(user, steadyState, Date.now());
}

export async function setDemoTokenBalance(
  userId: string,
  symbol: DemoSymbol,
  amount: number
) {
  const user = await getUserOrThrow(userId);
  const currentState = parseDemoState(user.xperxDemoState) ?? {
    mode: "synthetic_xperx" as const,
    positions: [
      buildDemoPosition("TSLA", 20),
      buildDemoPosition("AAPL", 60),
    ],
  };

  const nextPositions = new Map(
    currentState.positions.map((position) => [position.symbol, position])
  );
  nextPositions.set(symbol, buildDemoPosition(symbol, amount));

  const nextState: DemoState = {
    mode: "synthetic_xperx",
    positions: Array.from(nextPositions.values()),
  };

  await db
    .update(users)
    .set({
      xperxDemoState: JSON.stringify(nextState),
    })
    .where(eq(users.id, user.id));

  await syncUserToXperx(user);
  await syncDemoStateToXperx(user, nextState, Date.now());

  return getUserPerksPayload(userId);
}

export async function enqueueXperxSyncJob(
  userId: string,
  jobType: XperxSyncJobType,
  payload?: Record<string, unknown>
) {
  await db.insert(xperxSyncJobs).values({
    userId,
    jobType,
    payload: payload ? JSON.stringify(payload) : null,
  });
}

export function startXperxSyncLoop(intervalMs = 15_000) {
  const tick = async () => {
    if (processing) return;
    processing = true;
    try {
      await processPendingXperxSyncJobs();
    } catch (error) {
      console.error("[xperx] sync loop failed", error);
    } finally {
      processing = false;
    }
  };

  tick().catch(console.error);
  return setInterval(() => {
    tick().catch(console.error);
  }, intervalMs);
}

export async function getUserPerksPayload(userId: string) {
  const user = await getUserOrThrow(userId);

  if (!isXperxConfigured()) {
    return cachedOrFallback(user, "xPerx client integration is not configured");
  }

  try {
    await syncUserToXperx(user);
    await syncHoldingsToXperx(user);

    const [catalogResponse, progressResponse] = await Promise.all([
      fetchXperxCatalog(XPERX_CHAIN_ID),
      fetchXperxProgress(user.walletAddress, XPERX_CHAIN_ID),
    ]);

    const payload = buildPerksPayload(
      user,
      catalogResponse.perks,
      progressResponse.perks,
      false
    );

    await db
      .update(users)
      .set({
        xperxSyncStatus: "healthy",
        xperxLastSyncAt: new Date(),
        xperxLastSyncError: null,
        xperxPerksCache: JSON.stringify(payload),
      })
      .where(eq(users.id, user.id));

    return payload;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown xPerx error";
    console.error(`[xperx] perks fetch failed for user=${user.id}: ${message}`);

    await db
      .update(users)
      .set({
        xperxSyncStatus: "degraded",
        xperxLastSyncError: message,
      })
      .where(eq(users.id, user.id));

    return cachedOrFallback(user, message);
  }
}

export async function processPendingXperxSyncJobs(limit = 10) {
  if (!isXperxConfigured()) return;

  const now = new Date();
  const jobs = await db
    .select()
    .from(xperxSyncJobs)
    .where(
      and(
        or(
          eq(xperxSyncJobs.status, "pending"),
          eq(xperxSyncJobs.status, "failed")
        ),
        lte(xperxSyncJobs.availableAt, now)
      )
    )
    .orderBy(asc(xperxSyncJobs.availableAt), asc(xperxSyncJobs.createdAt))
    .limit(limit);

  for (const job of jobs) {
    await processJob(job);
  }
}

async function processJob(job: SyncJobRow) {
  const attempt = job.attempts + 1;
  const now = new Date();

  await db
    .update(xperxSyncJobs)
    .set({
      status: "processing",
      attempts: attempt,
      updatedAt: now,
      lastError: null,
    })
    .where(eq(xperxSyncJobs.id, job.id));

  try {
    const user = await getUserOrThrow(job.userId);

    if (job.jobType === "sync_user") {
      await syncUserToXperx(user);
    } else if (job.jobType === "sync_holdings") {
      await syncUserToXperx(user);
      await syncHoldingsToXperx(user);
    } else {
      throw new Error(`Unsupported xPerx sync job type: ${job.jobType}`);
    }

    await db
      .update(xperxSyncJobs)
      .set({
        status: "completed",
        updatedAt: new Date(),
        lastError: null,
      })
      .where(eq(xperxSyncJobs.id, job.id));

    await db
      .update(users)
      .set({
        xperxSyncStatus: "healthy",
        xperxLastSyncAt: new Date(),
        xperxLastSyncError: null,
      })
      .where(eq(users.id, job.userId));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown xPerx error";
    const terminal = attempt >= job.maxAttempts;
    const nextRun = new Date(Date.now() + retryDelayMs(attempt));

    console.error(
      `[xperx] job ${job.id} (${job.jobType}) failed for user=${job.userId}: ${message}`
    );

    await db
      .update(xperxSyncJobs)
      .set({
        status: terminal ? "failed" : "pending",
        availableAt: nextRun,
        lastError: message,
        updatedAt: new Date(),
      })
      .where(eq(xperxSyncJobs.id, job.id));

    await db
      .update(users)
      .set({
        xperxSyncStatus: "degraded",
        xperxLastSyncError: message,
      })
      .where(eq(users.id, job.userId));
  }
}

async function syncUserToXperx(user: UserRow) {
  await syncXperxUser({
    externalUserId: user.id,
    walletAddress: user.walletAddress,
    chain: XPERX_CHAIN_ID,
    metadata: JSON.stringify({ email: user.email }),
  });
}

async function syncHoldingsToXperx(user: UserRow) {
  const demoState = parseDemoState(user.xperxDemoState);
  if (demoState) {
    await syncDemoStateToXperx(user, demoState, Date.now());
    return;
  }

  const snapshot = await euler.getHoldingSnapshot(user.walletAddress as Address);

  await syncXperxHoldings({
    externalUserId: user.id,
    walletAddress: user.walletAddress,
    chain: XPERX_CHAIN_ID,
    asOfTimestamp: Date.now(),
    positions: snapshot.map((position) => ({
      tokenAddress: position.tokenAddress.toLowerCase(),
      tokenSymbol: toXperxSymbol(position.symbol),
      walletBalance: position.walletBalance.toString(),
      vaultBalance: position.vaultBalance.toString(),
      effectiveBalance: position.effectiveBalance.toString(),
      vaultAddress: position.vaultAddress.toLowerCase(),
      balanceMethod: "sharesOf",
    })),
  });
}

async function getUserOrThrow(userId: string) {
  const [user] = await db
    .select()
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  if (!user) {
    throw new Error(`User ${userId} not found`);
  }

  return user;
}

function cachedOrFallback(user: UserRow, reason: string) {
  if (user.xperxPerksCache) {
    try {
      const cached = JSON.parse(user.xperxPerksCache);
      return {
        ...cached,
        syncStatus: "degraded",
        stale: true,
        lastSyncedAt:
          user.xperxLastSyncAt?.toISOString() ??
          cached.lastSyncedAt ??
          null,
        error: reason,
      };
    } catch {
      // fall through
    }
  }

  return {
    syncStatus: "degraded",
    stale: true,
    lastSyncedAt: user.xperxLastSyncAt?.toISOString() ?? null,
    error: reason,
    perks: [],
  };
}

function buildPerksPayload(
  user: UserRow,
  catalog: XperxCatalogPerk[],
  progress: XperxProgressPerk[],
  stale: boolean
) {
  const progressById = new Map(progress.map((item) => [item.perk.id, item]));
  const perks = catalog.map((perk) => {
    const state = progressById.get(perk.id);
    const currentBalanceRaw = state?.currentBalance ?? "0";
    const requiredBalanceRaw = state?.requiredBalance ?? perk.minBalance;

    return {
      id: perk.id,
      partnerId: perk.partnerId,
      partnerName: perk.partner?.companyName ?? "Partner",
      name: perk.name,
      description: perk.description,
      tokenSymbol: perk.tokenSymbol,
      chain: perk.chain,
      benefitType: perk.benefitType,
      benefitValue: perk.benefitValue,
      perkType: perk.perkType,
      currentBalanceRaw,
      requiredBalanceRaw,
      currentBalance: Number(formatUnits(BigInt(currentBalanceRaw), 18)),
      requiredBalance: Number(formatUnits(BigInt(requiredBalanceRaw), 18)),
      progressPct: state?.progressPct ?? 0,
      holdingDays: state?.holdingDays ?? 0,
      requiredHoldingDays: state?.requiredHoldingDays ?? perk.minHoldDays,
      holdingProgressPct: state?.holdingProgressPct ?? 0,
      eligibleNow: state?.eligibleNow ?? false,
      holdingPeriodMet: state?.holdingPeriodMet ?? false,
      claimStatus: state?.claimStatus ?? null,
      autoClaimState: state?.autoClaimState ?? "locked",
      readyForCheckout: state?.readyForCheckout ?? false,
      lastClaimedAt: state?.lastClaimedAt ?? null,
      lastRevokedAt: state?.lastRevokedAt ?? null,
      sourceConfig: perk.sourceConfig ?? {
        tokenAddress: perk.tokenAddress,
        vaultAddress: null,
        balanceMethod: "balanceOf" as const,
      },
    };
  });

  return {
    syncStatus: "healthy",
    stale,
    lastSyncedAt: new Date().toISOString(),
    walletAddress: user.walletAddress,
    perks,
  };
}

export function toXperxSymbol(symbol: string) {
  if (symbol === "AAPL") return "xAPPL";
  return `x${symbol}`;
}

function retryDelayMs(attempt: number) {
  return Math.min(5 * 60_000, 5_000 * 2 ** Math.min(attempt, 5));
}

function parseDemoState(raw: string | null | undefined): DemoState | null {
  if (!raw) return null;

  try {
    const parsed = JSON.parse(raw) as DemoState;
    if (parsed?.mode !== "synthetic_xperx" || !Array.isArray(parsed.positions)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

async function syncDemoStateToXperx(
  user: UserRow,
  demoState: DemoState,
  asOfTimestamp: number
) {
  await syncXperxHoldings({
    externalUserId: user.id,
    walletAddress: user.walletAddress,
    chain: XPERX_CHAIN_ID,
    asOfTimestamp,
    positions: demoState.positions.map((position) => ({
      tokenAddress: position.tokenAddress.toLowerCase(),
      tokenSymbol: toXperxSymbol(position.symbol),
      walletBalance: position.walletBalance,
      vaultBalance: position.vaultBalance,
      effectiveBalance: position.effectiveBalance,
      vaultAddress: position.vaultAddress.toLowerCase(),
      balanceMethod: position.balanceMethod,
    })),
  });
}

function buildDemoPosition(symbol: DemoSymbol, amount: number): DemoPositionState {
  const dep = deployments.tokens[symbol];
  const amountWei = parseUnits(amount.toString(), 18).toString();

  return {
    symbol,
    tokenAddress: dep.token.toLowerCase() as `0x${string}`,
    vaultAddress: dep.vault.toLowerCase() as `0x${string}`,
    walletBalance: "0",
    vaultBalance: amountWei,
    effectiveBalance: amountWei,
    balanceMethod: "sharesOf",
  };
}
