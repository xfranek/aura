import type { ScanResult } from "@xperx/castar-sdk";
import type {
  PartnerEntitlementState,
  PartnerVerificationResult,
  PerkWebhookEnvelope,
  VerificationSession,
} from "@xperx/partner-sdk";

export interface BerkshireDemoConnectionState {
  backendBaseUrl: string;
  connected: boolean;
  partnerId: string | null;
  webhookUrl: string | null;
  webhookSecretConfigured: boolean;
  lastError: string | null;
}

export interface BerkshireDemoWalletState {
  address: string | null;
  chainId: number;
}

export interface BerkshireDemoWebhookRecord {
  receivedAt: string;
  applied: boolean;
  event: PerkWebhookEnvelope;
}

export interface BerkshireDemoTransferRecord {
  direction: "revoke" | "reactivate";
  amount: string;
  hash: string | null;
  from: string | null;
  to: string | null;
  blockNumber: number | null;
  status: "confirmed" | "failed";
  requestedAt: string;
  matchedEventId: string | null;
  errorMessage: string | null;
}

export interface BerkshireDemoState {
  connection: BerkshireDemoConnectionState;
  mockWallet: BerkshireDemoWalletState;
  transfer: {
    enabled: boolean;
    tokenAddress: string | null;
    peerAddress: string | null;
  };
  session: VerificationSession | null;
  lastScan: ScanResult | null;
  lastVerification: PartnerVerificationResult | null;
  entitlement: PartnerEntitlementState | null;
  webhookInbox: BerkshireDemoWebhookRecord[];
  transfers: BerkshireDemoTransferRecord[];
}
