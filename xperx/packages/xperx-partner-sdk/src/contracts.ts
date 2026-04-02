export const PERK_WEBHOOK_API_VERSION = "2026-04-01";

export type PerkWebhookEventType =
  | "perk.activated"
  | "perk.revoked"
  | "perk.reactivated";

export type PerkEntitlementStatus = "active" | "inactive";

export type PerkWebhookReason =
  | "claimed"
  | "balance_below_threshold"
  | "reactivated";

export interface PerkWebhookPerk {
  id: string;
  partnerId: string;
  name: string;
  description: string | null;
  benefitType: string;
  benefitValue: string | null;
  tokenSymbol: string;
  tokenAddress: string;
  chain: number;
  minBalance: string;
  minHoldDays: number;
  onChainPerkId: number;
}

export interface PerkWebhookSubject {
  userId: string;
  walletAddress: string;
}

export interface PerkWebhookClaim {
  id: string;
  attestationUid: string;
  previousClaimId: string | null;
}

export interface PerkWebhookEntitlement {
  status: PerkEntitlementStatus;
  reason: PerkWebhookReason;
}

export interface PerkWebhookBalance {
  current: string;
  required: string;
  previous: string | null;
}

export interface PerkWebhookTransaction {
  claimTxHash: string | null;
  transferTxHash: string | null;
}

export interface PerkWebhookVerificationSession {
  sessionId: string | null;
  metadata: string | null;
}

export interface PerkWebhookTimestamps {
  claimedAt: string | null;
  revokedAt: string | null;
  reactivatedAt: string | null;
  reactivationEligibleAt: string | null;
}

export interface PerkWebhookData {
  perk: PerkWebhookPerk;
  subject: PerkWebhookSubject;
  claim: PerkWebhookClaim;
  entitlement: PerkWebhookEntitlement;
  balance: PerkWebhookBalance;
  transaction: PerkWebhookTransaction;
  verificationSession: PerkWebhookVerificationSession;
  timestamps: PerkWebhookTimestamps;
}

export interface PerkWebhookEnvelope {
  id: string;
  type: PerkWebhookEventType;
  apiVersion: typeof PERK_WEBHOOK_API_VERSION;
  createdAt: string;
  data: PerkWebhookData;
}

export interface BuildPerkWebhookDataParams {
  perk: PerkWebhookPerk;
  subject: PerkWebhookSubject;
  claim: PerkWebhookClaim;
  entitlement: PerkWebhookEntitlement;
  balance: PerkWebhookBalance;
  transaction?: Partial<PerkWebhookTransaction>;
  verificationSession?: Partial<PerkWebhookVerificationSession>;
  timestamps?: Partial<PerkWebhookTimestamps>;
}

const defaultTransaction: PerkWebhookTransaction = {
  claimTxHash: null,
  transferTxHash: null,
};

const defaultVerificationSession: PerkWebhookVerificationSession = {
  sessionId: null,
  metadata: null,
};

const defaultTimestamps: PerkWebhookTimestamps = {
  claimedAt: null,
  revokedAt: null,
  reactivatedAt: null,
  reactivationEligibleAt: null,
};

export function buildPerkWebhookData(
  params: BuildPerkWebhookDataParams
): PerkWebhookData {
  return {
    perk: params.perk,
    subject: params.subject,
    claim: params.claim,
    entitlement: params.entitlement,
    balance: params.balance,
    transaction: {
      ...defaultTransaction,
      ...params.transaction,
    },
    verificationSession: {
      ...defaultVerificationSession,
      ...params.verificationSession,
    },
    timestamps: {
      ...defaultTimestamps,
      ...params.timestamps,
    },
  };
}

// ─── Verification Sessions ─────────────────────

export type VerificationSessionStatus =
  | "pending"
  | "scanned"
  | "verifying"
  | "verified"
  | "failed"
  | "expired";

export interface VerificationSession {
  sessionId: string;
  status: VerificationSessionStatus;
  qrUrl?: string;
  qrContent?: string;
  shortCode?: string;
  expiresAt: string;
  metadata?: string | null;
  verification?: {
    attestationUID: string;
    txHash: string;
    walletAddress: string;
    claimId: string;
    perkId: string;
    verifiedAt: string;
  };
  error?: { code: string; message: string };
}

export interface CreateVerificationSessionOptions {
  perkId?: string;
  ttlSeconds?: number;
  metadata?: string;
}

export function isPerkWebhookEnvelope(
  value: unknown
): value is PerkWebhookEnvelope {
  if (!value || typeof value !== "object") return false;

  const envelope = value as Record<string, unknown>;
  const data = envelope.data as Record<string, unknown> | undefined;

  return (
    typeof envelope.id === "string" &&
    typeof envelope.type === "string" &&
    envelope.apiVersion === PERK_WEBHOOK_API_VERSION &&
    typeof envelope.createdAt === "string" &&
    !!data &&
    typeof data === "object" &&
    typeof (data.claim as Record<string, unknown> | undefined)?.id === "string" &&
    typeof (data.perk as Record<string, unknown> | undefined)?.id === "string" &&
    typeof (data.subject as Record<string, unknown> | undefined)?.walletAddress ===
      "string" &&
    typeof (
      data.entitlement as Record<string, unknown> | undefined
    )?.status === "string"
  );
}
