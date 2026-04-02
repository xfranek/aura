import { eq, and } from "drizzle-orm";
import { buildPerkWebhookData } from "@xperx/partner-sdk";
import type { db as DbType } from "../../db/client";
import type { BalanceService } from "../balance/balance.service";
import type { EASService } from "../attestation/eas.service";
import type { WebhookService } from "../webhook/webhook.service";
import type { ChainId } from "../balance/adapters/chain-adapter.interface";
import { perks, claims, walletTokenTracking } from "../../db/schema";
import {
  notFound,
  unprocessableEntity,
  conflict,
  badGateway,
} from "../../utils/errors";

export class ClaimService {
  constructor(
    private db: typeof DbType,
    private balanceService: BalanceService,
    private easService: EASService,
    private webhookService: WebhookService
  ) {}

  async claimPerk(params: {
    userId: string;
    walletAddress: `0x${string}`;
    chain: number;
    perkId: string;
    verificationSession?: {
      sessionId: string;
      metadata?: string | null;
    };
  }) {
    // Normalize address to lowercase for consistent DB matching
    const walletAddress = params.walletAddress.toLowerCase() as `0x${string}`;

    // 1. Get perk definition
    const perk = await this.db.query.perks.findFirst({
      where: eq(perks.id, params.perkId),
      with: { partner: true },
    });
    if (!perk) throw notFound("PERK_NOT_FOUND", "Perk not found");

    const tokenAddressLower = perk.tokenAddress.toLowerCase();

    const tracking = await this.db.query.walletTokenTracking.findFirst({
      where: and(
        eq(walletTokenTracking.walletAddress, walletAddress),
        eq(walletTokenTracking.tokenAddress, tokenAddressLower),
        eq(walletTokenTracking.chain, params.chain)
      ),
    });

    // 2. Check balance — ALWAYS fresh, NEVER cached
    const liveBalance = await this.balanceService.getBalance(
      params.chain as ChainId,
      walletAddress,
      tokenAddressLower as `0x${string}`,
      { forceRefresh: true }
    );

    const currentBalance =
      perk.eligibilitySource === "wallet_plus_vault"
        ? tracking?.effectiveBalance ?? 0n
        : tracking?.walletBalance ?? liveBalance.balance;

    if (currentBalance < perk.minBalance) {
      throw unprocessableEntity(
        "INSUFFICIENT_BALANCE",
        `Insufficient balance: ${currentBalance} < ${perk.minBalance}`,
        {
          current: currentBalance.toString(),
          required: perk.minBalance.toString(),
        }
      );
    }

    // 3. Check holding period (anti-gaming)
    if (!tracking) {
      throw unprocessableEntity(
        "HOLDING_PERIOD_NOT_MET",
        "No holding history found. You must hold tokens first.",
        { current: 0, required: perk.minHoldDays }
      );
    }

    const holdingDays =
      (Date.now() - tracking.firstSeenAt.getTime()) / (1000 * 60 * 60 * 24);
    if (holdingDays < perk.minHoldDays) {
      throw unprocessableEntity(
        "HOLDING_PERIOD_NOT_MET",
        `Minimum holding period not met: ${holdingDays.toFixed(1)} < ${perk.minHoldDays} days`,
        {
          current: Math.floor(holdingDays),
          required: perk.minHoldDays,
        }
      );
    }

    // 4. Check no active claim exists
    const existingClaim = await this.db.query.claims.findFirst({
      where: and(
        eq(claims.userId, params.userId),
        eq(claims.perkId, params.perkId),
        eq(claims.status, "ACTIVE")
      ),
    });

    if (existingClaim) {
      throw conflict(
        "DUPLICATE_ACTIVE_CLAIM",
        "You already have an active claim for this perk."
      );
    }

    // 5. Create EAS attestation via viem
    let attestationUID: `0x${string}`;
    let txHash: `0x${string}`;
    try {
      const result = await this.easService.createAttestation({
        token: perk.tokenAddress as `0x${string}`,
        minBalance: perk.minBalance,
        perkId: perk.onChainPerkId,
        wallet: walletAddress,
        minHoldDays: perk.minHoldDays,
      });
      attestationUID = result.attestationUID;
      txHash = result.txHash;
    } catch (err) {
      throw badGateway(
        "ATTESTATION_FAILED",
        `Failed to create attestation: ${err instanceof Error ? err.message : "unknown error"}`
      );
    }

    // 6. Store claim record
    const [claim] = await this.db
      .insert(claims)
      .values({
        userId: params.userId,
        perkId: params.perkId,
        walletAddress,
        chain: params.chain,
        tokenAddress: tokenAddressLower,
        attestationUid: attestationUID,
        txHash,
        status: "ACTIVE",
        balanceAtClaim: currentBalance,
      })
      .returning();

    // 7. Register for monitoring (upsert)
    await this.db
      .insert(walletTokenTracking)
      .values({
        walletAddress,
        tokenAddress: tokenAddressLower,
        chain: params.chain,
        firstSeenAt: tracking?.firstSeenAt ?? new Date(),
        walletBalance: tracking?.walletBalance ?? liveBalance.balance,
        vaultBalance:
          tracking?.vaultBalance ??
          (perk.eligibilitySource === "wallet_plus_vault"
            ? currentBalance - liveBalance.balance
            : 0n),
        effectiveBalance:
          tracking?.effectiveBalance ??
          (perk.eligibilitySource === "wallet_plus_vault"
            ? currentBalance
            : liveBalance.balance),
        vaultAddress: perk.vaultAddress ?? tracking?.vaultAddress ?? null,
        balanceMethod: perk.balanceMethod ?? tracking?.balanceMethod ?? null,
        lastBalanceCheck: currentBalance,
        lastSyncedAt: tracking?.lastSyncedAt ?? new Date(),
        hasActiveClaim: true,
      })
      .onConflictDoUpdate({
        target: [
          walletTokenTracking.walletAddress,
          walletTokenTracking.tokenAddress,
          walletTokenTracking.chain,
        ],
        set: {
          hasActiveClaim: true,
          walletBalance: tracking?.walletBalance ?? liveBalance.balance,
          vaultBalance:
            tracking?.vaultBalance ??
            (perk.eligibilitySource === "wallet_plus_vault"
              ? currentBalance - liveBalance.balance
              : 0n),
          effectiveBalance:
            tracking?.effectiveBalance ??
            (perk.eligibilitySource === "wallet_plus_vault"
              ? currentBalance
              : liveBalance.balance),
          vaultAddress: perk.vaultAddress ?? tracking?.vaultAddress ?? null,
          balanceMethod: perk.balanceMethod ?? tracking?.balanceMethod ?? null,
          lastBalanceCheck: currentBalance,
          lastSyncedAt: new Date(),
        },
      });

    // 8. Send webhook to partner
    await this.webhookService.dispatch(perk.partnerId, {
      type: "perk.activated",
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
          userId: params.userId,
          walletAddress,
        },
        claim: {
          id: claim.id,
          attestationUid: attestationUID,
          previousClaimId: null,
        },
        entitlement: {
          status: "active",
          reason: "claimed",
        },
        balance: {
          current: currentBalance.toString(),
          required: perk.minBalance.toString(),
          previous: null,
        },
        transaction: {
          claimTxHash: txHash,
        },
        verificationSession: {
          sessionId: params.verificationSession?.sessionId ?? null,
          metadata: params.verificationSession?.metadata ?? null,
        },
        timestamps: {
          claimedAt: claim.claimedAt.toISOString(),
        },
      }),
    });

    return {
      claimId: claim.id,
      attestationUID,
      txHash,
    };
  }
}
