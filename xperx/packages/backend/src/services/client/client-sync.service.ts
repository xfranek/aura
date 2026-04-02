import { and, desc, eq } from "drizzle-orm";
import { buildPerkWebhookData } from "@xperx/partner-sdk";
import crypto from "crypto";
import type { db as DbType } from "../../db/client";
import {
  claims,
  clientUsers,
  perks,
  users,
  wallets,
  walletTokenTracking,
} from "../../db/schema";
import type { ClaimService } from "../perks/claim.service";
import type { PerksService } from "../perks/perks.service";
import type { EASService } from "../attestation/eas.service";
import type { WebhookService } from "../webhook/webhook.service";
import type { VerificationService } from "../attestation/verify";
import { badRequest, notFound } from "../../utils/errors";

export interface ClientUserSyncInput {
  externalUserId: string;
  walletAddress: `0x${string}`;
  chain: number;
  metadata?: string | null;
}

export interface HoldingPositionInput {
  tokenAddress: `0x${string}`;
  tokenSymbol: string;
  walletBalance: string;
  vaultBalance: string;
  effectiveBalance: string;
  vaultAddress?: `0x${string}` | null;
  balanceMethod?: "balanceOf" | "sharesOf";
}

export interface ClientHoldingsSyncInput {
  walletAddress: `0x${string}`;
  chain: number;
  externalUserId?: string;
  asOfBlock?: string | null;
  asOfTimestamp?: number | null;
  positions: HoldingPositionInput[];
}

export class ClientSyncService {
  constructor(
    private db: typeof DbType,
    private perksService: PerksService,
    private claimService: ClaimService,
    private easService: EASService,
    private webhookService: WebhookService,
    private verificationService: VerificationService
  ) {}

  async syncUser(clientId: string, input: ClientUserSyncInput) {
    const walletAddress = input.walletAddress.toLowerCase() as `0x${string}`;

    let mapping = await this.db.query.clientUsers.findFirst({
      where: and(
        eq(clientUsers.clientId, clientId),
        eq(clientUsers.externalUserId, input.externalUserId)
      ),
    });

    const existingWallet = await this.db.query.wallets.findFirst({
      where: and(
        eq(wallets.chain, input.chain),
        eq(wallets.address, walletAddress)
      ),
    });

    let userId = mapping?.userId ?? existingWallet?.userId;
    let created = false;

    if (!userId) {
      const [newUser] = await this.db.insert(users).values({}).returning();
      userId = newUser.id;
      created = true;
    }

    if (!existingWallet) {
      await this.db.insert(wallets).values({
        userId,
        chain: input.chain,
        address: walletAddress,
      });
    }

    if (mapping) {
      await this.db
        .update(clientUsers)
        .set({
          userId,
          walletAddress,
          chain: input.chain,
          metadata: input.metadata ?? null,
          updatedAt: new Date(),
        })
        .where(eq(clientUsers.id, mapping.id));
    } else {
      const [inserted] = await this.db
        .insert(clientUsers)
        .values({
          clientId,
          userId,
          externalUserId: input.externalUserId,
          walletAddress,
          chain: input.chain,
          metadata: input.metadata ?? null,
        })
        .returning();
      mapping = inserted;
    }

    return {
      clientId,
      userId,
      externalUserId: input.externalUserId,
      walletAddress,
      chain: input.chain,
      created,
    };
  }

  async syncHoldings(clientId: string, input: ClientHoldingsSyncInput) {
    const walletAddress = input.walletAddress.toLowerCase() as `0x${string}`;
    const asOf = input.asOfTimestamp
      ? new Date(input.asOfTimestamp)
      : new Date();

    const wallet = await this.db.query.wallets.findFirst({
      where: and(
        eq(wallets.chain, input.chain),
        eq(wallets.address, walletAddress)
      ),
    });
    if (!wallet) {
      throw notFound("WALLET_NOT_REGISTERED", "Wallet must be synced first");
    }

    const clientUser = input.externalUserId
      ? await this.db.query.clientUsers.findFirst({
          where: and(
            eq(clientUsers.clientId, clientId),
            eq(clientUsers.externalUserId, input.externalUserId)
          ),
        })
      : await this.db.query.clientUsers.findFirst({
          where: and(
            eq(clientUsers.clientId, clientId),
            eq(clientUsers.walletAddress, walletAddress),
            eq(clientUsers.chain, input.chain)
          ),
        });

    if (!clientUser) {
      throw notFound(
        "CLIENT_USER_NOT_REGISTERED",
        "Client user must be synced before holdings"
      );
    }

    const existingTracking = await this.db.query.walletTokenTracking.findMany({
      where: and(
        eq(walletTokenTracking.walletAddress, walletAddress),
        eq(walletTokenTracking.chain, input.chain)
      ),
    });
    const existingByToken = new Map(
      existingTracking.map((row) => [row.tokenAddress.toLowerCase(), row])
    );

    const normalizedPositions = input.positions.map((position) => ({
      tokenAddress: position.tokenAddress.toLowerCase() as `0x${string}`,
      tokenSymbol: position.tokenSymbol,
      walletBalance: BigInt(position.walletBalance),
      vaultBalance: BigInt(position.vaultBalance),
      effectiveBalance: BigInt(position.effectiveBalance),
      vaultAddress: position.vaultAddress
        ? (position.vaultAddress.toLowerCase() as `0x${string}`)
        : null,
      balanceMethod: position.balanceMethod ?? "balanceOf",
    }));

    for (const position of normalizedPositions) {
      const existing = existingByToken.get(position.tokenAddress);
      const previousEffective = existing?.effectiveBalance ?? 0n;
      const nextEffective = position.effectiveBalance;
      const firstSeenAt =
        previousEffective > 0n && nextEffective > 0n
          ? existing!.firstSeenAt
          : asOf;

      await this.db
        .insert(walletTokenTracking)
        .values({
          walletAddress,
          tokenAddress: position.tokenAddress,
          chain: input.chain,
          firstSeenAt,
          walletBalance: position.walletBalance,
          vaultBalance: position.vaultBalance,
          effectiveBalance: position.effectiveBalance,
          vaultAddress: position.vaultAddress,
          balanceMethod: position.balanceMethod,
          lastBalanceCheck: position.effectiveBalance,
          lastSyncedAt: asOf,
        })
        .onConflictDoUpdate({
          target: [
            walletTokenTracking.walletAddress,
            walletTokenTracking.tokenAddress,
            walletTokenTracking.chain,
          ],
          set: {
            firstSeenAt,
            walletBalance: position.walletBalance,
            vaultBalance: position.vaultBalance,
            effectiveBalance: position.effectiveBalance,
            vaultAddress: position.vaultAddress,
            balanceMethod: position.balanceMethod,
            lastBalanceCheck: position.effectiveBalance,
            lastSyncedAt: asOf,
          },
        });
    }

    const providedTokens = new Set(
      normalizedPositions.map((position) => position.tokenAddress.toLowerCase())
    );
    for (const existing of existingTracking) {
      if (providedTokens.has(existing.tokenAddress.toLowerCase())) continue;

      await this.db
        .update(walletTokenTracking)
        .set({
          firstSeenAt: asOf,
          walletBalance: 0n,
          vaultBalance: 0n,
          effectiveBalance: 0n,
          lastBalanceCheck: 0n,
          lastSyncedAt: asOf,
          hasActiveClaim: false,
        })
        .where(eq(walletTokenTracking.id, existing.id));
    }

    await this.reconcileWallet(wallet.userId, walletAddress, input.chain);
    await this.refreshHasActiveClaims(walletAddress, input.chain);

    return {
      walletAddress,
      chain: input.chain,
      positionsSynced: normalizedPositions.length,
      asOf: asOf.toISOString(),
    };
  }

  async getCatalog(chain: number) {
    return this.perksService.listPerks({ chain });
  }

  async getProgress(walletAddress: `0x${string}`, chain: number) {
    return this.perksService.getWalletProgress(walletAddress, chain);
  }

  async checkoutVerify(
    walletAddress: `0x${string}`,
    chain: number,
    tokenSymbol: string
  ): Promise<{
    eligible: boolean;
    attestationUid?: string;
    tokenSymbol: string;
    currentBalance?: string;
    requiredBalance?: string;
    benefit?: { type: string; value: string };
    status: string;
  }> {
    // 1. Try attestation-based verification (continuous perks with active claims)
    const allActiveClaims = await this.db.query.claims.findMany({
      where: and(
        eq(claims.walletAddress, walletAddress),
        eq(claims.chain, chain),
        eq(claims.status, "ACTIVE")
      ),
      with: { perk: true },
    });

    const matchingClaim = allActiveClaims.find(
      (c) => c.perk.tokenSymbol.toUpperCase() === tokenSymbol.toUpperCase()
    );

    if (matchingClaim) {
      const verification = await this.verificationService.verifyAttestation(
        matchingClaim.attestationUid as `0x${string}`
      );

      if (verification.valid) {
        return {
          eligible: true,
          attestationUid: matchingClaim.attestationUid,
          tokenSymbol: verification.tokenSymbol,
          currentBalance: verification.currentBalance,
          requiredBalance: verification.requiredBalance,
          benefit: matchingClaim.perk.benefitValue
            ? { type: matchingClaim.perk.benefitType, value: matchingClaim.perk.benefitValue }
            : undefined,
          status: "active",
        };
      }
    }

    // 2. Fallback: check perk eligibility via progress (handles transactional perks
    //    that are ready_at_checkout but don't have a claim yet)
    const progress = await this.perksService.getWalletProgress(walletAddress, chain);
    const matchingProgress = progress.find(
      (p) => p.perk.tokenSymbol.toUpperCase() === tokenSymbol.toUpperCase()
        && p.eligibleNow
    );

    if (!matchingProgress) {
      return { eligible: false, tokenSymbol, status: "not_eligible" };
    }

    return {
      eligible: true,
      tokenSymbol: matchingProgress.perk.tokenSymbol,
      currentBalance: matchingProgress.currentBalance.toString(),
      requiredBalance: matchingProgress.requiredBalance.toString(),
      benefit: matchingProgress.perk.benefitValue
        ? { type: matchingProgress.perk.benefitType, value: matchingProgress.perk.benefitValue }
        : undefined,
      status: "eligible",
    };
  }

  private async reconcileWallet(
    userId: string,
    walletAddress: `0x${string}`,
    chain: number
  ) {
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
        with: { perk: { with: { partner: true } } },
        orderBy: [desc(claims.claimedAt)],
      }),
    ]);

    const trackingByToken = new Map(
      trackingRows.map((row) => [row.tokenAddress.toLowerCase(), row])
    );
    const latestClaimByPerk = new Map<string, (typeof walletClaims)[number]>();
    const activeClaimByPerk = new Map<string, (typeof walletClaims)[number]>();

    for (const claim of walletClaims) {
      if (!latestClaimByPerk.has(claim.perkId)) {
        latestClaimByPerk.set(claim.perkId, claim);
      }
      if (claim.status === "ACTIVE" && !activeClaimByPerk.has(claim.perkId)) {
        activeClaimByPerk.set(claim.perkId, claim);
      }
    }

    for (const perk of activePerks) {
      if (perk.perkType === "transactional") continue;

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
      const eligible =
        currentBalance >= perk.minBalance && holdingDays >= perk.minHoldDays;
      const activeClaim = activeClaimByPerk.get(perk.id);
      const latestClaim = latestClaimByPerk.get(perk.id);

      if (activeClaim && currentBalance < perk.minBalance) {
        await this.revokeClaim(activeClaim, perk, currentBalance);
        continue;
      }

      const requiresVerificationSession =
        perk.activationMode === "verification_session";

      if (!activeClaim && eligible) {
        if (
          latestClaim &&
          (latestClaim.status === "REVOKED" ||
            latestClaim.status === "PENDING_REACTIVATION")
        ) {
          await this.reactivateClaim(latestClaim, perk, currentBalance, walletAddress, chain);
          continue;
        }

        if (requiresVerificationSession) {
          continue;
        }

        try {
          await this.claimService.claimPerk({
            userId,
            walletAddress,
            chain,
            perkId: perk.id,
          });
        } catch (error) {
          const fallbackCreated = await this.tryCreateLocalFallbackClaim(
            {
              userId,
              perk,
              walletAddress,
              chain,
              currentBalance,
              eventType: "perk.activated",
            },
            error
          );

          if (!fallbackCreated) {
            throw error;
          }
        }
      }
    }
  }

  private async revokeClaim(claim: any, perk: any, currentBalance: bigint) {
    try {
      try {
        await this.easService.revokeAttestation(
          claim.attestationUid as `0x${string}`
        );
      } catch (err) {
        console.error(`[CLIENT_SYNC] Failed to revoke attestation: ${err}`);
      }

      await this.db
        .update(claims)
        .set({
          status: "REVOKED",
          revokedAt: new Date(),
          revokedReason: "balance_below_threshold",
          balanceAtRevocation: currentBalance,
        })
        .where(eq(claims.id, claim.id));

      await this.webhookService.dispatch(perk.partnerId, {
        type: "perk.revoked",
        data: buildPerkWebhookData({
          perk: {
            id: perk.id,
            partnerId: perk.partnerId,
            name: perk.name,
            description: perk.description,
            benefitType: perk.benefitType,
            benefitValue: perk.benefitValue,
            tokenSymbol: perk.tokenSymbol,
            tokenAddress: perk.tokenAddress,
            chain: perk.chain,
            minBalance: perk.minBalance.toString(),
            minHoldDays: perk.minHoldDays,
            onChainPerkId: perk.onChainPerkId,
          },
          subject: {
            userId: claim.userId,
            walletAddress: claim.walletAddress,
          },
          claim: {
            id: claim.id,
            attestationUid: claim.attestationUid,
            previousClaimId: claim.previousClaimId ?? null,
          },
          entitlement: {
            status: "inactive",
            reason: "balance_below_threshold",
          },
          balance: {
            current: currentBalance.toString(),
            required: perk.minBalance.toString(),
            previous: claim.balanceAtClaim.toString(),
          },
          transaction: {
            claimTxHash: claim.txHash,
          },
          timestamps: {
            claimedAt: claim.claimedAt.toISOString(),
            revokedAt: new Date().toISOString(),
          },
        }),
      });
    } catch (err) {
      console.error(`[CLIENT_SYNC] Failed to revoke claim ${claim.id}:`, err);
    }
  }

  private async reactivateClaim(
    claim: any,
    perk: any,
    currentBalance: bigint,
    walletAddress: `0x${string}`,
    chain: number
  ) {
    try {
      const result = await this.easService.createAttestation({
        token: perk.tokenAddress as `0x${string}`,
        minBalance: perk.minBalance,
        perkId: perk.onChainPerkId,
        wallet: walletAddress,
        minHoldDays: perk.minHoldDays,
      });

      await this.db
        .update(claims)
        .set({ status: "SUPERSEDED" })
        .where(eq(claims.id, claim.id));

      const [newClaim] = await this.db
        .insert(claims)
        .values({
          userId: claim.userId,
          perkId: claim.perkId,
          walletAddress,
          chain,
          tokenAddress: claim.tokenAddress,
          attestationUid: result.attestationUID,
          txHash: result.txHash,
          status: "ACTIVE",
          balanceAtClaim: currentBalance,
          previousClaimId: claim.id,
        })
        .returning();

      await this.webhookService.dispatch(perk.partnerId, {
        type: "perk.reactivated",
        data: buildPerkWebhookData({
          perk: {
            id: perk.id,
            partnerId: perk.partnerId,
            name: perk.name,
            description: perk.description,
            benefitType: perk.benefitType,
            benefitValue: perk.benefitValue,
            tokenSymbol: perk.tokenSymbol,
            tokenAddress: perk.tokenAddress,
            chain: perk.chain,
            minBalance: perk.minBalance.toString(),
            minHoldDays: perk.minHoldDays,
            onChainPerkId: perk.onChainPerkId,
          },
          subject: {
            userId: claim.userId,
            walletAddress,
          },
          claim: {
            id: newClaim.id,
            attestationUid: result.attestationUID,
            previousClaimId: claim.id,
          },
          entitlement: {
            status: "active",
            reason: "reactivated",
          },
          balance: {
            current: currentBalance.toString(),
            required: perk.minBalance.toString(),
            previous: claim.balanceAtRevocation?.toString?.() ?? null,
          },
          transaction: {
            claimTxHash: result.txHash,
          },
          timestamps: {
            claimedAt: newClaim.claimedAt.toISOString(),
            reactivatedAt: new Date().toISOString(),
            reactivationEligibleAt:
              claim.reactivationEligibleAt?.toISOString?.() ?? null,
          },
        }),
      });
    } catch (err) {
      const fallbackCreated = await this.tryCreateLocalFallbackClaim(
        {
          userId: claim.userId,
          perk,
          walletAddress,
          chain,
          currentBalance,
          eventType: "perk.reactivated",
          previousClaimId: claim.id,
          previousClaimedAt: claim.claimedAt,
          previousRevokedAt: claim.revokedAt ?? null,
        },
        err
      );

      if (!fallbackCreated) {
        console.error(
          `[CLIENT_SYNC] Failed to reactivate claim ${claim.id}:`,
          err
        );
      }
    }
  }

  private async refreshHasActiveClaims(
    walletAddress: `0x${string}`,
    chain: number
  ) {
    const [trackingRows, activeClaims] = await Promise.all([
      this.db.query.walletTokenTracking.findMany({
        where: and(
          eq(walletTokenTracking.walletAddress, walletAddress),
          eq(walletTokenTracking.chain, chain)
        ),
      }),
      this.db.query.claims.findMany({
        where: and(
          eq(claims.walletAddress, walletAddress),
          eq(claims.chain, chain),
          eq(claims.status, "ACTIVE")
        ),
      }),
    ]);

    const activeTokens = new Set(
      activeClaims.map((claim) => claim.tokenAddress.toLowerCase())
    );

    for (const row of trackingRows) {
      await this.db
        .update(walletTokenTracking)
        .set({
          hasActiveClaim: activeTokens.has(row.tokenAddress.toLowerCase()),
        })
        .where(eq(walletTokenTracking.id, row.id));
    }
  }

  private async tryCreateLocalFallbackClaim(
    params: {
      userId: string;
      perk: any;
      walletAddress: `0x${string}`;
      chain: number;
      currentBalance: bigint;
      eventType: "perk.activated" | "perk.reactivated";
      previousClaimId?: string;
      previousClaimedAt?: Date | null;
      previousRevokedAt?: Date | null;
    },
    error: unknown
  ) {
    if (process.env.ALLOW_LOCAL_CLAIM_FALLBACK !== "true") {
      return false;
    }

    const message = error instanceof Error ? error.message : String(error);
    console.warn(
      `[CLIENT_SYNC] Falling back to local claim for perk ${params.perk.id}: ${message}`
    );

    if (params.previousClaimId) {
      await this.db
        .update(claims)
        .set({ status: "SUPERSEDED" })
        .where(eq(claims.id, params.previousClaimId));
    }

    const syntheticUid = `0x${crypto.randomBytes(32).toString("hex")}` as `0x${string}`;
    const syntheticTx = `0x${crypto.randomBytes(32).toString("hex")}` as `0x${string}`;

    const [claim] = await this.db
      .insert(claims)
      .values({
        userId: params.userId,
        perkId: params.perk.id,
        walletAddress: params.walletAddress,
        chain: params.chain,
        tokenAddress: params.perk.tokenAddress,
        attestationUid: syntheticUid,
        txHash: syntheticTx,
        status: "ACTIVE",
        balanceAtClaim: params.currentBalance,
        previousClaimId: params.previousClaimId ?? null,
      })
      .returning();

    await this.webhookService.dispatch(params.perk.partnerId, {
      type: params.eventType,
      data: buildPerkWebhookData({
        perk: {
          id: params.perk.id,
          partnerId: params.perk.partnerId,
          name: params.perk.name,
          description: params.perk.description,
          benefitType: params.perk.benefitType,
          benefitValue: params.perk.benefitValue,
          tokenSymbol: params.perk.tokenSymbol,
          tokenAddress: params.perk.tokenAddress,
          chain: params.perk.chain,
          minBalance: params.perk.minBalance.toString(),
          minHoldDays: params.perk.minHoldDays,
          onChainPerkId: params.perk.onChainPerkId,
        },
        subject: {
          userId: params.userId,
          walletAddress: params.walletAddress,
        },
        claim: {
          id: claim.id,
          attestationUid: syntheticUid,
          previousClaimId: params.previousClaimId ?? null,
        },
        entitlement: {
          status: "active",
          reason: params.eventType === "perk.reactivated" ? "reactivated" : "claimed",
        },
        balance: {
          current: params.currentBalance.toString(),
          required: params.perk.minBalance.toString(),
          previous: null,
        },
        transaction: {
          claimTxHash: syntheticTx,
        },
        timestamps: {
          claimedAt: claim.claimedAt.toISOString(),
          ...(params.eventType === "perk.reactivated"
            ? {
                reactivatedAt: new Date().toISOString(),
                revokedAt: params.previousRevokedAt?.toISOString?.() ?? null,
                previousClaimedAt:
                  params.previousClaimedAt?.toISOString?.() ?? null,
              }
            : {}),
        },
      }),
    });

    return true;
  }
}
