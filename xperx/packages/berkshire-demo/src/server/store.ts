import {
  reducePerkEntitlement,
  type PartnerEntitlementState,
  type PartnerVerificationResult,
  type PerkWebhookEnvelope,
  type VerificationSession,
} from "@xperx/partner-sdk";
import type { ScanResult } from "@xperx/castar-sdk";
import type {
  BerkshireDemoConnectionState,
  BerkshireDemoState,
  BerkshireDemoTransferRecord,
  BerkshireDemoWebhookRecord,
} from "../demo-contract";

export class BerkshireDemoStore {
  private readonly state: BerkshireDemoState;

  constructor(
    backendBaseUrl: string,
    chainId: number,
    mockWalletAddress: string | null,
    tokenAddress: string | null,
    peerAddress: string | null
  ) {
    this.state = {
      connection: {
        backendBaseUrl,
        connected: false,
        partnerId: null,
        webhookUrl: null,
        webhookSecretConfigured: false,
        lastError: null,
      },
      mockWallet: {
        address: mockWalletAddress,
        chainId,
      },
      transfer: {
        enabled: Boolean(tokenAddress && peerAddress),
        tokenAddress,
        peerAddress,
      },
      session: null,
      lastScan: null,
      lastVerification: null,
      entitlement: null,
      webhookInbox: [],
      transfers: [],
    };
  }

  snapshot(): BerkshireDemoState {
    return structuredClone(this.state);
  }

  setConnection(patch: Partial<BerkshireDemoConnectionState>) {
    this.state.connection = {
      ...this.state.connection,
      ...patch,
    };
  }

  setSession(session: VerificationSession | null) {
    this.state.session = session;
  }

  setLastScan(result: ScanResult | null) {
    this.state.lastScan = result;
  }

  setLastVerification(result: PartnerVerificationResult | null) {
    this.state.lastVerification = result;
  }

  clearFlow() {
    this.state.session = null;
    this.state.lastScan = null;
    this.state.lastVerification = null;
    this.state.entitlement = null;
    this.state.webhookInbox = [];
    this.state.transfers = [];
  }

  clearTransientFlow() {
    this.state.session = null;
    this.state.lastScan = null;
    this.state.lastVerification = null;
    this.state.transfers = [];
  }

  webhookCount(): number {
    return this.state.webhookInbox.length;
  }

  recordWebhook(
    event: PerkWebhookEnvelope,
    applied: boolean,
    receivedAt: string
  ): BerkshireDemoWebhookRecord {
    const current = this.state.entitlement;
    const next = reducePerkEntitlement(current, event);

    if (next !== current) {
      this.state.entitlement = next;
    }

    const record: BerkshireDemoWebhookRecord = {
      receivedAt,
      applied,
      event,
    };
    this.state.webhookInbox = [record, ...this.state.webhookInbox];

    if (event.type === "perk.revoked") {
      this.matchLatestTransfer("revoke", event.id);
    } else if (event.type === "perk.reactivated") {
      this.matchLatestTransfer("reactivate", event.id);
    }

    return record;
  }

  recordTransfer(record: BerkshireDemoTransferRecord) {
    this.state.transfers = [record, ...this.state.transfers];
  }

  private matchLatestTransfer(
    direction: BerkshireDemoTransferRecord["direction"],
    eventId: string
  ) {
    const match = this.state.transfers.find(
      (transfer) =>
        transfer.direction === direction &&
        transfer.status === "confirmed" &&
        transfer.matchedEventId === null
    );

    if (!match) return;
    match.matchedEventId = eventId;
  }

  currentEntitlement(): PartnerEntitlementState | null {
    return this.state.entitlement;
  }
}
