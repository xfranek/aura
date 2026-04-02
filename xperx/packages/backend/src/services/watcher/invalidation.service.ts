import { and, desc, eq, or } from "drizzle-orm";
import { buildPerkWebhookData } from "@xperx/partner-sdk";
import type { db as DbType } from "../../db/client";
import type { BalanceService } from "../balance/balance.service";
import type { EffectiveBalanceService } from "../balance/effective-balance.service";
import type { EASService } from "../attestation/eas.service";
import type { WebhookService } from "../webhook/webhook.service";
import type {
  TransferEvent,
  ChainId,
} from "../balance/adapters/chain-adapter.interface";
import { claims, perks, walletTokenTracking } from "../../db/schema";

type TrackingConfig = {
  eligibilitySource: "wallet" | "wallet_plus_vault";
  vaultAddress: `0x${string}` | null;
  balanceMethod: "balanceOf" | "sharesOf";
};

export class InvalidationService {
  constructor(
    private db: typeof DbType,
    private balanceService: BalanceService,
    private effectiveBalanceService: EffectiveBalanceService,
    private easService: EASService,
    private webhookService: WebhookService
  ) {}

  async processTransfer(raw: TransferEvent) {
    const event: TransferEvent = {
      ...raw,
      from: raw.from.toLowerCase() as `0x${string}`,
      to: raw.to.toLowerCase() as `0x${string}`,
      tokenAddress: raw.tokenAddress.toLowerCase() as `0x${string}`,
    };

    console.log(
      `[INVALIDATION] processTransfer: from=${event.from} to=${event.to} token=${event.tokenAddress} chain=${event.chain}`
    );

    await this.balanceService.invalidateCache(
      event.chain,
      event.from,
      event.tokenAddress
    );
    await this.balanceService.invalidateCache(
      event.chain,
      event.to,
      event.tokenAddress
    );

    if (event.from !== ZERO_ADDRESS) {
      await this.refreshTracking(event.from, event.tokenAddress, event.chain);
    }
    if (event.to !== ZERO_ADDRESS) {
      await this.refreshTracking(event.to, event.tokenAddress, event.chain);
    }

    await this.checkForInvalidation(event);
    await this.checkForReactivation(event);
  }

  private async checkForInvalidation(event: TransferEvent) {
    if (event.from === ZERO_ADDRESS) return;

    const [activeClaims, tracking] = await Promise.all([
      this.db.query.claims.findMany({
        where: and(
          eq(claims.walletAddress, event.from),
          eq(claims.tokenAddress, event.tokenAddress),
          eq(claims.chain, Number(event.chain)),
          eq(claims.status, "ACTIVE")
        ),
        with: { perk: { with: { partner: true } } },
      }),
      this.db.query.walletTokenTracking.findFirst({
        where: and(
          eq(walletTokenTracking.walletAddress, event.from),
          eq(walletTokenTracking.tokenAddress, event.tokenAddress),
          eq(walletTokenTracking.chain, Number(event.chain))
        ),
      }),
    ]);

    console.log(
      `[INVALIDATION] checkForInvalidation: found ${activeClaims.length} active claims for ${event.from}`
    );

    if (activeClaims.length === 0) {
      await this.refreshHasActiveClaims(event.from, event.tokenAddress, event.chain);
      return;
    }

    for (const claim of activeClaims) {
      if (claim.perk.perkType === "transactional") continue;

      const currentBalance = this.getClaimBalance(claim.perk, tracking);
      if (currentBalance >= claim.perk.minBalance) continue;

      try {
        console.log(
          `[INVALIDATION] Wallet ${event.from} dropped below threshold for perk ${claim.perkId}. ` +
            `Balance: ${currentBalance}, Required: ${claim.perk.minBalance}`
        );

        try {
          const txHash = await this.easService.revokeAttestation(
            claim.attestationUid as `0x${string}`
          );
          console.log(
            `[INVALIDATION] Revoked attestation ${claim.attestationUid}, tx: ${txHash}`
          );
        } catch (err) {
          console.error(`[INVALIDATION] Failed to revoke attestation: ${err}`);
        }

        await this.db
          .update(claims)
          .set({
            status: "REVOKED",
            revokedAt: new Date(),
            revokedReason: "balance_below_threshold",
            balanceAtRevocation: currentBalance,
            revocationTxHash: event.transactionHash,
          })
          .where(eq(claims.id, claim.id));

        await this.webhookService.dispatch(claim.perk.partnerId, {
          type: "perk.revoked",
          data: buildPerkWebhookData({
            perk: {
              id: claim.perk.id,
              partnerId: claim.perk.partnerId,
              name: claim.perk.name,
              description: claim.perk.description,
              benefitType: claim.perk.benefitType,
              benefitValue: claim.perk.benefitValue,
              tokenSymbol: claim.perk.tokenSymbol,
              tokenAddress: claim.perk.tokenAddress,
              chain: claim.perk.chain,
              minBalance: claim.perk.minBalance.toString(),
              minHoldDays: claim.perk.minHoldDays,
              onChainPerkId: claim.perk.onChainPerkId,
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
              required: claim.perk.minBalance.toString(),
              previous: claim.balanceAtClaim.toString(),
            },
            transaction: {
              claimTxHash: claim.txHash,
              transferTxHash: event.transactionHash,
            },
            timestamps: {
              claimedAt: claim.claimedAt.toISOString(),
              revokedAt: new Date().toISOString(),
            },
          }),
        });
      } catch (err) {
        console.error(
          `[INVALIDATION] Failed to process claim ${claim.id}: ${err}`
        );
      }
    }

    await this.refreshHasActiveClaims(event.from, event.tokenAddress, event.chain);
  }

  private async checkForReactivation(event: TransferEvent) {
    if (event.to === ZERO_ADDRESS) return;

    const [revokedClaims, tracking] = await Promise.all([
      this.db.query.claims.findMany({
        where: and(
          eq(claims.walletAddress, event.to),
          eq(claims.tokenAddress, event.tokenAddress),
          eq(claims.chain, Number(event.chain)),
          or(
            and(
              eq(claims.status, "REVOKED"),
              eq(claims.revokedReason, "balance_below_threshold")
            ),
            eq(claims.status, "PENDING_REACTIVATION")
          )
        ),
        with: { perk: { with: { partner: true } } },
        orderBy: [desc(claims.claimedAt)],
      }),
      this.db.query.walletTokenTracking.findFirst({
        where: and(
          eq(walletTokenTracking.walletAddress, event.to),
          eq(walletTokenTracking.tokenAddress, event.tokenAddress),
          eq(walletTokenTracking.chain, Number(event.chain))
        ),
      }),
    ]);

    if (revokedClaims.length === 0) {
      await this.refreshHasActiveClaims(event.to, event.tokenAddress, event.chain);
      return;
    }

    for (const claim of revokedClaims) {
      const currentBalance = this.getClaimBalance(claim.perk, tracking);
      if (currentBalance < claim.perk.minBalance) continue;

      const holdingDays =
        tracking && currentBalance > 0n
          ? (Date.now() - tracking.firstSeenAt.getTime()) /
            (1000 * 60 * 60 * 24)
          : 0;

      if (holdingDays < claim.perk.minHoldDays) {
        await this.db
          .update(claims)
          .set({
            status: "PENDING_REACTIVATION",
            reactivationEligibleAt: new Date(
              (tracking?.firstSeenAt.getTime() || Date.now()) +
                claim.perk.minHoldDays * 24 * 60 * 60 * 1000
            ),
          })
          .where(eq(claims.id, claim.id));
        continue;
      }

      let attestationUID: string;
      let txHash: string;
      try {
        const result = await this.easService.createAttestation({
          token: claim.tokenAddress as `0x${string}`,
          minBalance: claim.perk.minBalance,
          perkId: claim.perk.onChainPerkId,
          wallet: event.to,
          minHoldDays: claim.perk.minHoldDays,
        });
        attestationUID = result.attestationUID;
        txHash = result.txHash;
        console.log(
          `[REACTIVATION] Created attestation ${attestationUID}, tx: ${txHash}`
        );
      } catch (err) {
        console.error(
          `[REACTIVATION] Failed to create attestation for claim ${claim.id} / perk ${claim.perkId}: ${err}. ` +
            `Skipping reactivation — will retry on next qualifying transfer.`
        );
        continue;
      }

      await this.db
        .update(claims)
        .set({ status: "SUPERSEDED" })
        .where(eq(claims.id, claim.id));

      const [newClaim] = await this.db
        .insert(claims)
        .values({
          userId: claim.userId,
          perkId: claim.perkId,
          walletAddress: event.to,
          chain: Number(event.chain),
          tokenAddress: claim.tokenAddress,
          attestationUid: attestationUID,
          txHash,
          status: "ACTIVE",
          balanceAtClaim: currentBalance,
          previousClaimId: claim.id,
        })
        .returning();

      await this.webhookService.dispatch(claim.perk.partnerId, {
        type: "perk.reactivated",
        data: buildPerkWebhookData({
          perk: {
            id: claim.perk.id,
            partnerId: claim.perk.partnerId,
            name: claim.perk.name,
            description: claim.perk.description,
            benefitType: claim.perk.benefitType,
            benefitValue: claim.perk.benefitValue,
            tokenSymbol: claim.perk.tokenSymbol,
            tokenAddress: claim.perk.tokenAddress,
            chain: claim.perk.chain,
            minBalance: claim.perk.minBalance.toString(),
            minHoldDays: claim.perk.minHoldDays,
            onChainPerkId: claim.perk.onChainPerkId,
          },
          subject: {
            userId: claim.userId,
            walletAddress: event.to,
          },
          claim: {
            id: newClaim.id,
            attestationUid: attestationUID,
            previousClaimId: claim.id,
          },
          entitlement: {
            status: "active",
            reason: "reactivated",
          },
          balance: {
            current: currentBalance.toString(),
            required: claim.perk.minBalance.toString(),
            previous: claim.balanceAtRevocation?.toString() ?? null,
          },
          transaction: {
            claimTxHash: txHash,
            transferTxHash: event.transactionHash,
          },
          timestamps: {
            claimedAt: newClaim.claimedAt.toISOString(),
            reactivatedAt: new Date().toISOString(),
            reactivationEligibleAt:
              claim.reactivationEligibleAt?.toISOString() ?? null,
          },
        }),
      });
    }

    await this.refreshHasActiveClaims(event.to, event.tokenAddress, event.chain);
  }

  private async refreshTracking(
    walletAddress: `0x${string}`,
    tokenAddress: `0x${string}`,
    chain: ChainId
  ) {
    const [existing, matchingPerks] = await Promise.all([
      this.db.query.walletTokenTracking.findFirst({
        where: and(
          eq(walletTokenTracking.walletAddress, walletAddress),
          eq(walletTokenTracking.tokenAddress, tokenAddress),
          eq(walletTokenTracking.chain, Number(chain))
        ),
      }),
      this.db.query.perks.findMany({
        where: and(
          eq(perks.isActive, true),
          eq(perks.chain, Number(chain)),
          eq(perks.tokenAddress, tokenAddress)
        ),
      }),
    ]);

    const config = this.resolveTrackingConfig(matchingPerks, existing);
    const position = await this.effectiveBalanceService.readPosition({
      chain: Number(chain),
      walletAddress,
      tokenAddress,
      vaultAddress: config.vaultAddress,
      balanceMethod: config.balanceMethod,
    });

    const now = new Date();
    const previousEffective =
      existing?.effectiveBalance ?? existing?.lastBalanceCheck ?? 0n;
    const nextEffective =
      config.eligibilitySource === "wallet_plus_vault"
        ? position.effectiveBalance
        : position.walletBalance;

    let firstSeenAt = existing?.firstSeenAt ?? now;
    if (previousEffective <= 0n && nextEffective > 0n) {
      firstSeenAt = now;
    } else if (previousEffective > 0n && nextEffective <= 0n) {
      firstSeenAt = now;
    }

    await this.db
      .insert(walletTokenTracking)
      .values({
        walletAddress,
        tokenAddress,
        chain: Number(chain),
        firstSeenAt,
        walletBalance: position.walletBalance,
        vaultBalance: position.vaultBalance,
        effectiveBalance: position.effectiveBalance,
        vaultAddress: config.vaultAddress,
        balanceMethod: config.balanceMethod,
        lastBalanceCheck: nextEffective,
        lastSyncedAt: now,
        hasActiveClaim: existing?.hasActiveClaim ?? false,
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
          vaultAddress: config.vaultAddress,
          balanceMethod: config.balanceMethod,
          lastBalanceCheck: nextEffective,
          lastSyncedAt: now,
        },
      });
  }

  private resolveTrackingConfig(
    matchingPerks: Array<{
      eligibilitySource: string;
      vaultAddress: string | null;
      balanceMethod: string | null;
    }>,
    existing:
      | {
          vaultAddress: string | null;
          balanceMethod: string | null;
        }
      | undefined
  ): TrackingConfig {
    const combinedPerk = matchingPerks.find(
      (perk) => perk.eligibilitySource === "wallet_plus_vault"
    );
    if (combinedPerk) {
      return {
        eligibilitySource: "wallet_plus_vault",
        vaultAddress: (combinedPerk.vaultAddress as `0x${string}` | null) ?? null,
        balanceMethod:
          (combinedPerk.balanceMethod as "balanceOf" | "sharesOf" | null) ??
          "balanceOf",
      };
    }

    const fallbackPerk = matchingPerks[0];
    if (fallbackPerk) {
      return {
        eligibilitySource: "wallet",
        vaultAddress: null,
        balanceMethod:
          (fallbackPerk.balanceMethod as "balanceOf" | "sharesOf" | null) ??
          "balanceOf",
      };
    }

    return {
      eligibilitySource: existing?.vaultAddress ? "wallet_plus_vault" : "wallet",
      vaultAddress: (existing?.vaultAddress as `0x${string}` | null) ?? null,
      balanceMethod:
        (existing?.balanceMethod as "balanceOf" | "sharesOf" | null) ??
        "balanceOf",
    };
  }

  private getClaimBalance(
    perk: {
      eligibilitySource: string;
    },
    tracking:
      | {
          walletBalance: bigint | null;
          effectiveBalance: bigint | null;
        }
      | undefined
  ) {
    if (perk.eligibilitySource === "wallet_plus_vault") {
      return tracking?.effectiveBalance ?? 0n;
    }
    return tracking?.walletBalance ?? 0n;
  }

  private async refreshHasActiveClaims(
    walletAddress: `0x${string}`,
    tokenAddress: `0x${string}`,
    chain: ChainId
  ) {
    const activeClaim = await this.db.query.claims.findFirst({
      where: and(
        eq(claims.walletAddress, walletAddress),
        eq(claims.tokenAddress, tokenAddress),
        eq(claims.chain, Number(chain)),
        eq(claims.status, "ACTIVE")
      ),
    });

    await this.db
      .update(walletTokenTracking)
      .set({ hasActiveClaim: Boolean(activeClaim) })
      .where(
        and(
          eq(walletTokenTracking.walletAddress, walletAddress),
          eq(walletTokenTracking.tokenAddress, tokenAddress),
          eq(walletTokenTracking.chain, Number(chain))
        )
      );
  }
}

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";
