import {
  decodeAbiParameters,
  parseAbiParameters,
} from "viem";
import { and, eq } from "drizzle-orm";
import type { EASService } from "./eas.service";
import type { db as DbType } from "../../db/client";
import { perks } from "../../db/schema";
import type { EffectiveBalanceService } from "../balance/effective-balance.service";

const schemaParams = parseAbiParameters(
  "address token, uint256 minBalance, uint256 perkId, address wallet, uint256 minHoldDays"
);

export interface VerificationResult {
  valid: boolean;
  currentBalance: string;
  requiredBalance: string;
  tokenSymbol: string;
  walletAddress: string;
  status: "active" | "revoked" | "expired" | "insufficient_balance";
}

type Attestation = Awaited<ReturnType<EASService["getAttestation"]>>;

export class VerificationService {
  constructor(
    private db: typeof DbType,
    private chainId: number,
    private easService: EASService,
    private tokenRegistry: Map<string, { symbol: string; decimals: number }>,
    private effectiveBalanceService: EffectiveBalanceService
  ) {}

  async verifyAttestation(
    attestationUID: `0x${string}`
  ): Promise<VerificationResult> {
    const att = await this.easService.getAttestation(attestationUID);

    // Check revocation
    if (att.revocationTime !== 0n) {
      return this.buildResult(att, 0n, "revoked");
    }

    // Check expiration
    if (
      att.expirationTime !== 0n &&
      att.expirationTime < BigInt(Math.floor(Date.now() / 1000))
    ) {
      return this.buildResult(att, 0n, "expired");
    }

    // Decode schema data
    const decoded = decodeAbiParameters(schemaParams, att.data);
    const token = decoded[0] as `0x${string}`;
    const minBalance = decoded[1] as bigint;
    const perkId = Number(decoded[2] as bigint);
    const wallet = decoded[3] as `0x${string}`;

    const perk = await this.db.query.perks.findFirst({
      where: and(
        eq(perks.chain, this.chainId),
        eq(perks.tokenAddress, token.toLowerCase()),
        eq(perks.onChainPerkId, perkId)
      ),
    });
    const position = await this.effectiveBalanceService.readPosition({
      chain: this.chainId,
      walletAddress: wallet,
      tokenAddress: token,
      vaultAddress: perk?.vaultAddress ?? null,
      balanceMethod: (perk?.balanceMethod as "balanceOf" | "sharesOf" | null) ?? "balanceOf",
    });
    const currentBalance =
      perk?.eligibilitySource === "wallet_plus_vault"
        ? position.effectiveBalance
        : position.walletBalance;

    if (currentBalance < minBalance) {
      return this.buildResult(att, currentBalance, "insufficient_balance");
    }

    return this.buildResult(att, currentBalance, "active");
  }

  private buildResult(
    att: Attestation,
    currentBalance: bigint,
    status: VerificationResult["status"]
  ): VerificationResult {
    const decoded = decodeAbiParameters(schemaParams, att.data);
    const token = decoded[0] as `0x${string}`;
    const minBalance = decoded[1] as bigint;
    const wallet = decoded[3] as `0x${string}`;

    const tokenInfo = this.tokenRegistry.get(token.toLowerCase()) ?? {
      symbol: "UNKNOWN",
      decimals: 18,
    };

    return {
      valid: status === "active",
      currentBalance: currentBalance.toString(),
      requiredBalance: minBalance.toString(),
      tokenSymbol: tokenInfo.symbol,
      walletAddress: wallet,
      status,
    };
  }
}
