import type { ScanResult, EligiblePerk, Claim, ParsedQrUrl } from "./types";

export interface CastarXPerxClientOptions {
  baseUrl?: string;
  fetch?: typeof fetch;
}

export class CastarXPerxClient {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;

  constructor(options?: CastarXPerxClientOptions) {
    const base = options?.baseUrl ?? "https://api.xperx.example.com/v1";
    this.baseUrl = base.endsWith("/") ? base.slice(0, -1) : base;
    this.fetchImpl = options?.fetch ?? fetch;
  }

  /**
   * Parse a QR code URL scanned by the Castar app.
   * Expected format: https://app.castar.io/verify/{sessionId}?t={nonce}
   */
  static parseQrUrl(url: string): ParsedQrUrl | null {
    try {
      const parsed = new URL(url);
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

  /**
   * Submit a QR scan to xPerx for verification.
   * Called after the user scans the QR code in the Castar app.
   */
  async submitScan(
    userToken: string,
    sessionId: string,
    params: { nonce: string }
  ): Promise<ScanResult> {
    const response = await this.fetchImpl(
      `${this.baseUrl}/verify/sessions/${sessionId}/scan`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${userToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(params),
      }
    );

    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(
        `Scan failed: ${(err as any).error?.message ?? response.status}`
      );
    }

    return (await response.json()) as ScanResult;
  }

  /**
   * Get eligible perks for a wallet address.
   */
  async getEligiblePerks(
    userToken: string,
    walletAddress: string,
    chain: number
  ): Promise<EligiblePerk[]> {
    const params = new URLSearchParams({
      walletAddress,
      chain: String(chain),
    });

    const response = await this.fetchImpl(
      `${this.baseUrl}/perks/eligible?${params}`,
      {
        headers: { Authorization: `Bearer ${userToken}` },
      }
    );

    if (!response.ok) {
      throw new Error(`Failed to get eligible perks: ${response.status}`);
    }

    const data = (await response.json()) as { eligible: EligiblePerk[] };
    return data.eligible;
  }

  /**
   * List user's claims.
   */
  async listClaims(
    userToken: string,
    status?: string
  ): Promise<Claim[]> {
    const params = status ? `?status=${status}` : "";

    const response = await this.fetchImpl(
      `${this.baseUrl}/perks/claims${params}`,
      {
        headers: { Authorization: `Bearer ${userToken}` },
      }
    );

    if (!response.ok) {
      throw new Error(`Failed to list claims: ${response.status}`);
    }

    const data = (await response.json()) as { claims: Claim[] };
    return data.claims;
  }
}
