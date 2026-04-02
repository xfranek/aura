import { eq, and, desc } from "drizzle-orm";
import type { db as DbType } from "../../db/client";
import type { BalanceService } from "../balance/balance.service";
import type { ChainId } from "../balance/adapters/chain-adapter.interface";
import { perks, walletTokenTracking, claims } from "../../db/schema";

export class PerksService {
  constructor(
    private db: typeof DbType,
    private balanceService: BalanceService
  ) {}

  async listPerks(filters?: { chain?: number; tokenSymbol?: string }) {
    const allPerks = await this.db.query.perks.findMany({
      where: eq(perks.isActive, true),
      with: { partner: true },
    });

    let result = allPerks;
    if (filters?.chain) {
      result = result.filter((p) => p.chain === filters.chain);
    }
    if (filters?.tokenSymbol) {
      result = result.filter((p) => p.tokenSymbol === filters.tokenSymbol);
    }

    return result;
  }

  async getEligiblePerks(rawWalletAddress: `0x${string}`, chain: number) {
    const walletAddress = rawWalletAddress.toLowerCase() as `0x${string}`;
    const activePerks = await this.db.query.perks.findMany({
      where: and(eq(perks.isActive, true), eq(perks.chain, chain)),
      with: { partner: true },
    });

    const eligible = await Promise.all(
      activePerks.map(async (perk) => {
        try {
          const tracking =
            await this.db.query.walletTokenTracking.findFirst({
              where: and(
                eq(walletTokenTracking.walletAddress, walletAddress),
                eq(
                  walletTokenTracking.tokenAddress,
                  perk.tokenAddress.toLowerCase()
                ),
                eq(walletTokenTracking.chain, chain)
              ),
            });

          const balance =
            perk.eligibilitySource === "wallet_plus_vault"
              ? tracking?.effectiveBalance ?? 0n
              : tracking?.walletBalance ??
                (
                  await this.balanceService.getBalance(
                    chain as ChainId,
                    walletAddress,
                    perk.tokenAddress.toLowerCase() as `0x${string}`
                  )
                ).balance;

          const holdingDays = tracking
            ? balance > 0n
              ? (Date.now() - tracking.firstSeenAt.getTime()) /
                (1000 * 60 * 60 * 24)
              : 0
            : 0;

          return {
            perk,
            currentBalance: balance.toString(),
            eligible: balance >= perk.minBalance,
            meetsHoldingPeriod: holdingDays >= perk.minHoldDays,
          };
        } catch {
          return {
            perk,
            currentBalance: "0",
            eligible: false,
            meetsHoldingPeriod: false,
          };
        }
      })
    );

    return eligible;
  }

  async getWalletProgress(rawWalletAddress: `0x${string}`, chain: number) {
    const walletAddress = rawWalletAddress.toLowerCase() as `0x${string}`;

    const [activePerks, trackingRows, walletClaims] = await Promise.all([
      this.db.query.perks.findMany({
        where: and(eq(perks.isActive, true), eq(perks.chain, chain)),
        with: { partner: true },
      }),
      this.db.query.walletTokenTracking.findMany({
        where: and(
          eq(walletTokenTracking.walletAddress, walletAddress),
          eq(walletTokenTracking.chain, chain)
        ),
      }),
      this.db.query.claims.findMany({
        where: and(
          eq(claims.walletAddress, walletAddress),
          eq(claims.chain, chain)
        ),
        orderBy: [desc(claims.claimedAt)],
      }),
    ]);

    const trackingByToken = new Map(
      trackingRows.map((row) => [row.tokenAddress.toLowerCase(), row])
    );
    const latestClaimByPerk = new Map<string, (typeof walletClaims)[number]>();
    for (const claim of walletClaims) {
      if (!latestClaimByPerk.has(claim.perkId)) {
        latestClaimByPerk.set(claim.perkId, claim);
      }
    }

    return activePerks.map((perk) => {
      const tracking = trackingByToken.get(perk.tokenAddress.toLowerCase());
      const currentBalance =
        perk.eligibilitySource === "wallet_plus_vault"
          ? tracking?.effectiveBalance ?? 0n
          : tracking?.walletBalance ?? 0n;
      const holdingDays =
        tracking && currentBalance > 0n
          ? (Date.now() - tracking.firstSeenAt.getTime()) /
            (1000 * 60 * 60 * 24)
          : 0;
      const eligibleNow = currentBalance >= perk.minBalance;
      const holdingPeriodMet = holdingDays >= perk.minHoldDays;
      const latestClaim = latestClaimByPerk.get(perk.id) ?? null;
      const activeClaim = latestClaim?.status === "ACTIVE" ? latestClaim : null;
      const progressPct =
        perk.minBalance > 0n
          ? Math.min(100, Number((currentBalance * 10000n) / perk.minBalance) / 100)
          : 100;
      const holdingProgressPct =
        perk.minHoldDays > 0
          ? Math.min(100, (holdingDays / perk.minHoldDays) * 100)
          : 100;

      let autoClaimState:
        | "locked"
        | "tracking"
        | "eligible"
        | "claiming"
        | "claimed"
        | "revoked"
        | "ready_at_checkout" = "locked";

      if (perk.perkType === "transactional") {
        autoClaimState =
          eligibleNow && holdingPeriodMet ? "ready_at_checkout" : "locked";
      } else if (activeClaim) {
        autoClaimState = "claimed";
      } else if (latestClaim?.status === "REVOKED") {
        autoClaimState = "revoked";
      } else if (eligibleNow && holdingPeriodMet) {
        autoClaimState = "eligible";
      } else if (eligibleNow || currentBalance > 0n) {
        autoClaimState = "tracking";
      }

      return {
        perk,
        currentBalance: currentBalance.toString(),
        requiredBalance: perk.minBalance.toString(),
        progressPct,
        holdingDays,
        requiredHoldingDays: perk.minHoldDays,
        holdingProgressPct,
        eligibleNow,
        holdingPeriodMet,
        claimStatus: latestClaim?.status ?? null,
        autoClaimState,
        perkType: perk.perkType,
        activationMode: perk.activationMode,
        readyForCheckout:
          perk.perkType === "transactional" && eligibleNow && holdingPeriodMet,
        lastClaimedAt: latestClaim?.claimedAt?.toISOString?.() ?? null,
        lastRevokedAt: latestClaim?.revokedAt?.toISOString?.() ?? null,
      };
    });
  }

  async listClaims(userId: string, statusFilter?: string) {
    if (statusFilter) {
      return this.db.query.claims.findMany({
        where: and(
          eq(claims.userId, userId),
          eq(claims.status, statusFilter as typeof claims.status.enumValues[number])
        ),
        with: { perk: true },
      });
    }

    return this.db.query.claims.findMany({
      where: eq(claims.userId, userId),
      with: { perk: true },
    });
  }
}
