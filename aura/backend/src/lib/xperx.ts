import { SiweMessage } from "siwe";
import { privateKeyToAccount } from "viem/accounts";

const XPERX_BASE_URL = process.env.XPERX_BASE_URL;
const XPERX_CLIENT_API_KEY = process.env.XPERX_CLIENT_API_KEY;
export const XPERX_CHAIN_ID = Number(process.env.XPERX_CHAIN_ID ?? 763373);

export interface XperxCatalogPerk {
  id: string;
  partnerId: string;
  tokenAddress: string;
  tokenSymbol: string;
  chain: number;
  minBalance: string;
  minHoldDays: number;
  onChainPerkId: number;
  name: string;
  description: string | null;
  benefitType: string;
  benefitValue: string | null;
  perkType: "continuous" | "transactional";
  eligibilitySource?: "wallet" | "wallet_plus_vault";
  sourceConfig?: {
    tokenAddress: string;
    vaultAddress: string | null;
    balanceMethod: "balanceOf" | "sharesOf";
  };
  partner?: {
    id: string;
    companyName: string;
  };
}

export interface XperxProgressPerk {
  perk: XperxCatalogPerk;
  currentBalance: string;
  requiredBalance: string;
  progressPct: number;
  holdingDays: number;
  requiredHoldingDays: number;
  holdingProgressPct: number;
  eligibleNow: boolean;
  holdingPeriodMet: boolean;
  claimStatus: string | null;
  autoClaimState:
    | "locked"
    | "tracking"
    | "eligible"
    | "claiming"
    | "claimed"
    | "revoked"
    | "ready_at_checkout";
  perkType: "continuous" | "transactional";
  readyForCheckout: boolean;
  lastClaimedAt: string | null;
  lastRevokedAt: string | null;
}

export interface XperxHoldingPosition {
  tokenAddress: string;
  tokenSymbol: string;
  walletBalance: string;
  vaultBalance: string;
  effectiveBalance: string;
  vaultAddress?: string | null;
  balanceMethod?: "balanceOf" | "sharesOf";
}

export interface XperxParsedQrSession {
  sessionId: string;
  nonce: string;
}

export interface XperxScanQrResult {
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

export function isXperxConfigured() {
  return Boolean(XPERX_BASE_URL && XPERX_CLIENT_API_KEY);
}

export async function syncXperxUser(payload: {
  externalUserId: string;
  walletAddress: string;
  chain: number;
  metadata?: string | null;
}) {
  return xperxRequest("/v1/client/users/sync", {
    method: "POST",
    body: payload,
  });
}

export async function syncXperxHoldings(payload: {
  externalUserId: string;
  walletAddress: string;
  chain: number;
  asOfTimestamp?: number;
  positions: XperxHoldingPosition[];
}) {
  return xperxRequest("/v1/client/holdings/sync", {
    method: "POST",
    body: payload,
  });
}

export async function fetchXperxCatalog(chain: number) {
  const params = new URLSearchParams({ chain: String(chain) });
  return xperxRequest<{ perks: XperxCatalogPerk[] }>(
    `/v1/client/perks/catalog?${params.toString()}`,
    { method: "GET" }
  );
}

export async function fetchXperxProgress(walletAddress: string, chain: number) {
  const params = new URLSearchParams({
    walletAddress,
    chain: String(chain),
  });
  return xperxRequest<{ perks: XperxProgressPerk[] }>(
    `/v1/client/perks/progress?${params.toString()}`,
    { method: "GET" }
  );
}

export function parseXperxVerificationQr(
  qrContent: string
): XperxParsedQrSession | null {
  try {
    const parsed = new URL(qrContent);
    const segments = parsed.pathname.split("/").filter(Boolean);
    const verifyIdx = segments.indexOf("verify");
    if (verifyIdx === -1 || verifyIdx + 1 >= segments.length) return null;

    const sessionId = segments[verifyIdx + 1];
    const nonce = parsed.searchParams.get("t");
    if (!sessionId || !nonce) return null;

    return { sessionId, nonce };
  } catch {
    return null;
  }
}

export async function authenticateXperxUser(payload: {
  walletPrivateKey: `0x${string}`;
  walletAddress: string;
  chain: number;
}) {
  if (!XPERX_BASE_URL) {
    throw new Error("xPerx base URL is not configured");
  }

  const nonceResponse = await fetch(`${XPERX_BASE_URL}/v1/auth/nonce`);
  if (!nonceResponse.ok) {
    throw new Error(`Failed to create xPerx SIWE nonce: ${nonceResponse.status}`);
  }

  const noncePayload = (await nonceResponse.json()) as { nonce?: string };
  if (!noncePayload.nonce) {
    throw new Error("xPerx SIWE nonce was missing");
  }

  const baseUrl = new URL(XPERX_BASE_URL);
  const account = privateKeyToAccount(payload.walletPrivateKey);
  const message = new SiweMessage({
    domain: baseUrl.host,
    address: payload.walletAddress,
    statement: "Sign in to xPerx via Castar backend",
    uri: baseUrl.origin,
    version: "1",
    chainId: payload.chain,
    nonce: noncePayload.nonce,
    issuedAt: new Date().toISOString(),
  });

  const prepared = message.prepareMessage();
  const signature = await account.signMessage({ message: prepared });

  const response = await fetch(`${XPERX_BASE_URL}/v1/auth/siwe`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      message: prepared,
      signature,
    }),
  });

  const result = (await response.json().catch(() => null)) as
    | { token?: string; userId?: string; error?: { message?: string } }
    | null;

  if (!response.ok || !result?.token) {
    throw new Error(
      result?.error?.message ??
        `xPerx SIWE authentication failed with ${response.status}`
    );
  }

  return {
    token: result.token,
    userId: result.userId ?? null,
  };
}

export async function submitXperxQrScan(payload: {
  userToken: string;
  sessionId: string;
  nonce: string;
}) {
  if (!XPERX_BASE_URL) {
    throw new Error("xPerx base URL is not configured");
  }

  const response = await fetch(
    `${XPERX_BASE_URL}/v1/verify/sessions/${payload.sessionId}/scan`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${payload.userToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        nonce: payload.nonce,
      }),
    }
  );

  const result = (await response.json().catch(() => null)) as
    | XperxScanQrResult
    | { error?: { message?: string } }
    | null;

  if (!response.ok) {
    throw new Error(
      (result as { error?: { message?: string } } | null)?.error?.message ??
        `xPerx scan failed with ${response.status}`
    );
  }

  return result as XperxScanQrResult;
}

export async function submitXperxCodeScan(payload: {
  userToken: string;
  code: string;
}) {
  if (!XPERX_BASE_URL) {
    throw new Error("xPerx base URL is not configured");
  }

  const response = await fetch(`${XPERX_BASE_URL}/v1/verify/sessions/code/scan`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${payload.userToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      code: payload.code,
    }),
  });

  const result = (await response.json().catch(() => null)) as
    | XperxScanQrResult
    | { error?: { message?: string } }
    | null;

  if (!response.ok) {
    throw new Error(
      (result as { error?: { message?: string } } | null)?.error?.message ??
        `xPerx code scan failed with ${response.status}`
    );
  }

  return result as XperxScanQrResult;
}

export interface CheckoutVerifyResult {
  eligible: boolean;
  attestationUid?: string;
  tokenSymbol: string;
  currentBalance?: string;
  requiredBalance?: string;
  benefit?: { type: string; value: string };
  status: string;
}

export async function checkoutVerify(payload: {
  walletAddress: string;
  chain: number;
  tokenSymbol: string;
}): Promise<CheckoutVerifyResult> {
  return xperxRequest<CheckoutVerifyResult>("/v1/client/checkout/verify", {
    method: "POST",
    body: payload,
  });
}

async function xperxRequest<T = any>(
  path: string,
  init: { method: string; body?: unknown }
): Promise<T> {
  if (!XPERX_BASE_URL || !XPERX_CLIENT_API_KEY) {
    throw new Error("xPerx client integration is not configured");
  }

  const response = await fetch(`${XPERX_BASE_URL}${path}`, {
    method: init.method,
    headers: {
      Authorization: `Bearer ${XPERX_CLIENT_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: init.body ? JSON.stringify(init.body) : undefined,
  });

  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new Error(
      `xPerx ${init.method} ${path} failed: ${response.status} ${text}`.trim()
    );
  }

  return response.json();
}
