export interface ScanResult {
  status: "verified" | "failed";
  perk?: {
    id: string;
    name: string;
    benefitType: string;
    benefitValue: string | null;
  };
  claim?: {
    id: string;
    attestationUID: string;
    txHash: string;
  };
  error?: {
    code: string;
    message: string;
  };
}

export interface EligiblePerk {
  perk: {
    id: string;
    name: string;
    tokenSymbol: string;
    minBalance: string;
    minHoldDays: number;
    benefitType: string;
    benefitValue: string | null;
  };
  currentBalance: string;
  eligible: boolean;
  meetsHoldingPeriod: boolean;
}

export interface Claim {
  id: string;
  perkId: string;
  walletAddress: string;
  chain: number;
  attestationUid: string;
  txHash: string;
  status: string;
  balanceAtClaim: string;
  claimedAt: string;
}

export interface ParsedQrUrl {
  sessionId: string;
  nonce: string;
}
