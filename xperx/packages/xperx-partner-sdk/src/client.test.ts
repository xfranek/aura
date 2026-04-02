import { describe, expect, test } from "bun:test";
import {
  XPerxPartnerClient,
  reducePerkEntitlement,
  type PartnerEntitlementState,
} from "./client";
import {
  PERK_WEBHOOK_API_VERSION,
  buildPerkWebhookData,
  type PerkWebhookEnvelope,
} from "./contracts";
import { signWebhookPayload } from "./signing";

const SECRET = "whsec_test_secret";
const API_KEY = "sk_test_abc123.secret";

const basePerk = {
  id: "perk_1",
  partnerId: "partner_1",
  name: "Test Perk",
  description: null,
  benefitType: "discount",
  benefitValue: "10%",
  tokenSymbol: "USDC",
  tokenAddress: "0xtoken",
  chain: 1,
  minBalance: "100",
  minHoldDays: 0,
  onChainPerkId: 42,
};

function makeEnvelope(
  overrides?: Partial<PerkWebhookEnvelope>
): PerkWebhookEnvelope {
  return {
    id: "evt_1",
    type: "perk.activated",
    apiVersion: PERK_WEBHOOK_API_VERSION,
    createdAt: "2026-04-01T00:00:00Z",
    data: buildPerkWebhookData({
      perk: basePerk,
      subject: { userId: "user_1", walletAddress: "0xwallet" },
      claim: { id: "claim_1", attestationUid: "0xatt", previousClaimId: null },
      entitlement: { status: "active", reason: "claimed" },
      balance: { current: "200", required: "100", previous: null },
    }),
    ...overrides,
  };
}

// ── reducePerkEntitlement ───────────────────────────────────────────

describe("reducePerkEntitlement", () => {
  test("creates state from null", () => {
    const event = makeEnvelope();
    const state = reducePerkEntitlement(null, event);

    expect(state).toEqual({
      partnerUserKey: "user_1",
      perkId: "perk_1",
      claimId: "claim_1",
      attestationUid: "0xatt",
      status: "active",
      reason: "claimed",
      walletAddress: "0xwallet",
      lastEventId: "evt_1",
      updatedAt: "2026-04-01T00:00:00Z",
    });
  });

  test("updates state with newer event", () => {
    const first = makeEnvelope({ id: "evt_1", createdAt: "2026-04-01T00:00:00Z" });
    const second = makeEnvelope({
      id: "evt_2",
      type: "perk.revoked",
      createdAt: "2026-04-01T01:00:00Z",
      data: buildPerkWebhookData({
        perk: basePerk,
        subject: { userId: "user_1", walletAddress: "0xwallet" },
        claim: { id: "claim_1", attestationUid: "0xatt", previousClaimId: null },
        entitlement: { status: "inactive", reason: "balance_below_threshold" },
        balance: { current: "50", required: "100", previous: "200" },
      }),
    });

    const state1 = reducePerkEntitlement(null, first);
    const state2 = reducePerkEntitlement(state1, second);

    expect(state2.status).toBe("inactive");
    expect(state2.reason).toBe("balance_below_threshold");
    expect(state2.lastEventId).toBe("evt_2");
  });

  test("ignores duplicate event (same id)", () => {
    const event = makeEnvelope({ id: "evt_1" });
    const state = reducePerkEntitlement(null, event);
    const stateAgain = reducePerkEntitlement(state, event);

    expect(stateAgain).toBe(state); // same reference
  });

  test("ignores older event", () => {
    const newer = makeEnvelope({ id: "evt_2", createdAt: "2026-04-01T02:00:00Z" });
    const older = makeEnvelope({ id: "evt_1", createdAt: "2026-04-01T01:00:00Z" });

    const state = reducePerkEntitlement(null, newer);
    const stateAfterOld = reducePerkEntitlement(state, older);

    expect(stateAfterOld).toBe(state); // same reference, older ignored
  });
});

// ── XPerxPartnerClient ──────────────────────────────────────────────

describe("XPerxPartnerClient", () => {
  describe("constructor", () => {
    test("strips trailing slash from baseUrl", () => {
      const client = new XPerxPartnerClient({
        apiKey: API_KEY,
        webhookSecret: SECRET,
        baseUrl: "https://api.example.com/v1/",
      });
      // Verified indirectly via verifyPerk url
      expect(client).toBeDefined();
    });
  });

  describe("verifyPerk", () => {
    test("calls correct URL with auth header", async () => {
      let capturedUrl = "";
      let capturedHeaders: Record<string, string> = {};

      const mockFetch = async (url: string | URL | Request, init?: RequestInit) => {
        capturedUrl = url as string;
        capturedHeaders = Object.fromEntries(
          Object.entries((init?.headers as Record<string, string>) ?? {})
        );
        return new Response(
          JSON.stringify({
            valid: true,
            currentBalance: 200,
            requiredBalance: 100,
            tokenSymbol: "USDC",
            walletAddress: "0xwallet",
            status: "active",
          })
        );
      };

      const client = new XPerxPartnerClient({
        apiKey: API_KEY,
        webhookSecret: SECRET,
        baseUrl: "https://api.example.com/v1",
        fetch: mockFetch as typeof fetch,
      });

      const result = await client.verifyPerk("0xatt_uid");

      expect(capturedUrl).toBe("https://api.example.com/v1/verify/0xatt_uid");
      expect(capturedHeaders["Authorization"]).toBe(`Bearer ${API_KEY}`);
      expect(result.valid).toBe(true);
      expect(result.currentBalance).toBe(200);
    });

    test("strips trailing slash from baseUrl in request", async () => {
      let capturedUrl = "";
      const mockFetch = async (url: string | URL | Request) => {
        capturedUrl = url as string;
        return new Response(JSON.stringify({ valid: true }));
      };

      const client = new XPerxPartnerClient({
        apiKey: API_KEY,
        webhookSecret: SECRET,
        baseUrl: "https://api.example.com/v1/",
        fetch: mockFetch as typeof fetch,
      });

      await client.verifyPerk("0xuid");
      expect(capturedUrl).toBe("https://api.example.com/v1/verify/0xuid");
    });

    test("throws on non-ok response", async () => {
      const mockFetch = async () => new Response("", { status: 401 });

      const client = new XPerxPartnerClient({
        apiKey: API_KEY,
        webhookSecret: SECRET,
        fetch: mockFetch as typeof fetch,
      });

      expect(client.verifyPerk("0xuid")).rejects.toThrow(
        "xPerx verification failed with status 401"
      );
    });
  });

  describe("constructWebhookEvent", () => {
    test("validates and returns envelope for valid webhook", async () => {
      const envelope = makeEnvelope();
      const rawBody = JSON.stringify(envelope);
      const now = 1000000;
      const header = await signWebhookPayload(rawBody, SECRET, now);

      const client = new XPerxPartnerClient({
        apiKey: API_KEY,
        webhookSecret: SECRET,
      });

      const result = await client.constructWebhookEvent({
        rawBody,
        headers: { "x-xperx-signature": header },
        now,
      });

      expect(result.id).toBe("evt_1");
      expect(result.type).toBe("perk.activated");
    });

    test("works with Headers object", async () => {
      const envelope = makeEnvelope();
      const rawBody = JSON.stringify(envelope);
      const now = 1000000;
      const header = await signWebhookPayload(rawBody, SECRET, now);

      const client = new XPerxPartnerClient({
        apiKey: API_KEY,
        webhookSecret: SECRET,
      });

      const headers = new Headers();
      headers.set("x-xperx-signature", header);

      const result = await client.constructWebhookEvent({
        rawBody,
        headers,
        now,
      });

      expect(result.id).toBe("evt_1");
    });

    test("throws on missing signature header", async () => {
      const client = new XPerxPartnerClient({
        apiKey: API_KEY,
        webhookSecret: SECRET,
      });

      expect(
        client.constructWebhookEvent({
          rawBody: "{}",
          headers: {},
        })
      ).rejects.toThrow("Missing x-xperx-signature header");
    });

    test("throws on invalid signature", async () => {
      const client = new XPerxPartnerClient({
        apiKey: API_KEY,
        webhookSecret: SECRET,
      });

      expect(
        client.constructWebhookEvent({
          rawBody: "{}",
          headers: { "x-xperx-signature": "t=1000,v1=bad" },
          now: 1000,
        })
      ).rejects.toThrow("Invalid xPerx webhook signature");
    });

    test("throws on invalid payload structure", async () => {
      const invalidPayload = JSON.stringify({ id: "evt_1", not: "an envelope" });
      const now = 1000000;
      const header = await signWebhookPayload(invalidPayload, SECRET, now);

      const client = new XPerxPartnerClient({
        apiKey: API_KEY,
        webhookSecret: SECRET,
      });

      expect(
        client.constructWebhookEvent({
          rawBody: invalidPayload,
          headers: { "x-xperx-signature": header },
          now,
        })
      ).rejects.toThrow("Invalid xPerx webhook payload");
    });

    test("extracts signature from array-valued header", async () => {
      const envelope = makeEnvelope();
      const rawBody = JSON.stringify(envelope);
      const now = 1000000;
      const header = await signWebhookPayload(rawBody, SECRET, now);

      const client = new XPerxPartnerClient({
        apiKey: API_KEY,
        webhookSecret: SECRET,
      });

      const result = await client.constructWebhookEvent({
        rawBody,
        headers: { "x-xperx-signature": [header, "extra"] },
        now,
      });

      expect(result.id).toBe("evt_1");
    });

    test("header lookup is case-insensitive for plain object", async () => {
      const envelope = makeEnvelope();
      const rawBody = JSON.stringify(envelope);
      const now = 1000000;
      const header = await signWebhookPayload(rawBody, SECRET, now);

      const client = new XPerxPartnerClient({
        apiKey: API_KEY,
        webhookSecret: SECRET,
      });

      const result = await client.constructWebhookEvent({
        rawBody,
        headers: { "X-XPERX-SIGNATURE": header },
        now,
      });

      expect(result.id).toBe("evt_1");
    });
  });

  describe("applyWebhookEvent", () => {
    test("delegates to reducePerkEntitlement", () => {
      const client = new XPerxPartnerClient({
        apiKey: API_KEY,
        webhookSecret: SECRET,
      });

      const event = makeEnvelope();
      const state = client.applyWebhookEvent(null, event);

      expect(state.perkId).toBe("perk_1");
      expect(state.status).toBe("active");
    });
  });
});
