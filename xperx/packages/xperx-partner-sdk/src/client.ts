import {
  isPerkWebhookEnvelope,
  type PerkEntitlementStatus,
  type PerkWebhookEnvelope,
  type VerificationSession,
  type CreateVerificationSessionOptions,
} from "./contracts";
import { verifyWebhookSignature } from "./signing";

export interface PartnerVerificationResult {
  valid: boolean;
  currentBalance: string;
  requiredBalance: string;
  tokenSymbol: string;
  walletAddress: string;
  status: "active" | "revoked" | "expired" | "insufficient_balance";
}

export interface PartnerEntitlementState {
  partnerUserKey: string;
  perkId: string;
  claimId: string;
  attestationUid: string;
  status: PerkEntitlementStatus;
  reason: string;
  walletAddress: string;
  lastEventId: string;
  updatedAt: string;
}

export interface ConstructWebhookEventOptions {
  rawBody: string;
  headers: Headers | Record<string, string | string[] | undefined>;
  toleranceSeconds?: number;
  now?: number;
}

export interface XPerxPartnerClientOptions {
  apiKey: string;
  webhookSecret: string;
  baseUrl?: string;
  fetch?: typeof fetch;
}

function normalizeBaseUrl(baseUrl: string): string {
  return baseUrl.endsWith("/") ? baseUrl.slice(0, -1) : baseUrl;
}

function getHeader(
  headers: Headers | Record<string, string | string[] | undefined>,
  name: string
): string | undefined {
  if (headers instanceof Headers) {
    return headers.get(name) ?? headers.get(name.toLowerCase()) ?? undefined;
  }

  const match = Object.entries(headers).find(
    ([headerName]) => headerName.toLowerCase() === name.toLowerCase()
  );
  if (!match) return undefined;

  const value = match[1];
  return Array.isArray(value) ? value[0] : value;
}

export function reducePerkEntitlement(
  current: PartnerEntitlementState | null,
  event: PerkWebhookEnvelope
): PartnerEntitlementState {
  if (current?.lastEventId === event.id) {
    return current;
  }

  if (current && current.updatedAt > event.createdAt) {
    return current;
  }

  return {
    partnerUserKey: event.data.subject.userId,
    perkId: event.data.perk.id,
    claimId: event.data.claim.id,
    attestationUid: event.data.claim.attestationUid,
    status: event.data.entitlement.status,
    reason: event.data.entitlement.reason,
    walletAddress: event.data.subject.walletAddress,
    lastEventId: event.id,
    updatedAt: event.createdAt,
  };
}

export class XPerxPartnerClient {
  private readonly apiKey: string;
  private readonly webhookSecret: string;
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;

  constructor(options: XPerxPartnerClientOptions) {
    this.apiKey = options.apiKey;
    this.webhookSecret = options.webhookSecret;
    this.baseUrl = normalizeBaseUrl(
      options.baseUrl ?? "https://api.xperx.example.com/v1"
    );
    this.fetchImpl = options.fetch ?? fetch;
  }

  async verifyPerk(attestationUid: string): Promise<PartnerVerificationResult> {
    const response = await this.fetchImpl(
      `${this.baseUrl}/verify/${attestationUid}`,
      {
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
        },
      }
    );

    if (!response.ok) {
      throw new Error(
        `xPerx verification failed with status ${response.status}`
      );
    }

    return (await response.json()) as PartnerVerificationResult;
  }

  async constructWebhookEvent(
    options: ConstructWebhookEventOptions
  ): Promise<PerkWebhookEnvelope> {
    const signature = getHeader(options.headers, "x-xperx-signature");
    if (!signature) {
      throw new Error("Missing x-xperx-signature header");
    }

    const verified = await verifyWebhookSignature(
      options.rawBody,
      signature,
      this.webhookSecret,
      {
        toleranceSeconds: options.toleranceSeconds,
        now: options.now,
      }
    );

    if (!verified.isValid) {
      throw new Error(
        verified.reason
          ? `Invalid xPerx webhook signature: ${verified.reason}`
          : "Invalid xPerx webhook signature"
      );
    }

    const parsed = JSON.parse(options.rawBody) as unknown;
    if (!isPerkWebhookEnvelope(parsed)) {
      throw new Error("Invalid xPerx webhook payload");
    }

    return parsed;
  }

  applyWebhookEvent(
    current: PartnerEntitlementState | null,
    event: PerkWebhookEnvelope
  ): PartnerEntitlementState {
    return reducePerkEntitlement(current, event);
  }

  // ─── QR Verification Sessions ─────────────────

  async createVerificationSession(
    options: CreateVerificationSessionOptions = {}
  ): Promise<VerificationSession> {
    const response = await this.fetchImpl(
      `${this.baseUrl}/verify/sessions`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(options),
      }
    );

    if (!response.ok) {
      const contentType = response.headers.get("content-type");
      if (contentType?.includes("application/json")) {
        const err = await response.json();
        throw new Error(`Failed to create session: ${(err as any).error?.message ?? response.status}`);
      }
      throw new Error(`Failed to create session: ${response.status}`);
    }

    return (await response.json()) as VerificationSession;
  }

  async getVerificationSession(
    sessionId: string
  ): Promise<VerificationSession> {
    const response = await this.fetchImpl(
      `${this.baseUrl}/verify/sessions/${sessionId}`,
      {
        headers: { Authorization: `Bearer ${this.apiKey}` },
      }
    );

    if (!response.ok) {
      throw new Error(`Failed to get session: ${response.status}`);
    }

    return (await response.json()) as VerificationSession;
  }

  async cancelVerificationSession(sessionId: string): Promise<void> {
    const response = await this.fetchImpl(
      `${this.baseUrl}/verify/sessions/${sessionId}`,
      {
        method: "DELETE",
        headers: { Authorization: `Bearer ${this.apiKey}` },
      }
    );

    if (!response.ok) {
      throw new Error(`Failed to cancel session: ${response.status}`);
    }
  }
}
