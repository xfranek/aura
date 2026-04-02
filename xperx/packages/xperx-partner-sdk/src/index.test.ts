import { describe, expect, test } from "bun:test";
import {
  PERK_WEBHOOK_API_VERSION,
  XPerxPartnerClient,
  buildPerkWebhookData,
  isPerkWebhookEnvelope,
  reducePerkEntitlement,
  signWebhookPayload,
  type PerkWebhookEnvelope,
  verifyWebhookSignature,
} from "./index";

function buildEvent(overrides?: Partial<PerkWebhookEnvelope>): PerkWebhookEnvelope {
  return {
    id: "evt_1",
    type: "perk.activated",
    apiVersion: PERK_WEBHOOK_API_VERSION,
    createdAt: "2026-03-31T12:00:00.000Z",
    data: {
      perk: {
        id: "perk_1",
        partnerId: "partner_1",
        name: "Institutional Lounge Access",
        description: null,
        benefitType: "travel",
        benefitValue: "priority",
        tokenSymbol: "TSLAx",
        tokenAddress: "0x0000000000000000000000000000000000000001",
        chain: 763373,
        minBalance: "100000000000000000000",
        minHoldDays: 7,
        onChainPerkId: 1,
      },
      subject: {
        userId: "user_1",
        walletAddress: "0x00000000000000000000000000000000000000aa",
      },
      claim: {
        id: "claim_1",
        attestationUid: "0xabc",
        previousClaimId: null,
      },
      entitlement: {
        status: "active",
        reason: "claimed",
      },
      balance: {
        current: "150000000000000000000",
        required: "100000000000000000000",
        previous: null,
      },
      transaction: {
        claimTxHash: "0xtx",
        transferTxHash: null,
      },
      verificationSession: {
        sessionId: null,
        metadata: null,
      },
      timestamps: {
        claimedAt: "2026-03-31T12:00:00.000Z",
        revokedAt: null,
        reactivatedAt: null,
        reactivationEligibleAt: null,
      },
    },
    ...overrides,
  };
}

describe("verifyWebhookSignature", () => {
  test("accepts a valid signature", async () => {
    const payload = JSON.stringify(buildEvent());
    const header = await signWebhookPayload(payload, "whsec_test", 1_743_422_400);

    const result = await verifyWebhookSignature(payload, header, "whsec_test", {
      now: 1_743_422_450,
    });

    expect(result).toEqual({
      isValid: true,
      timestamp: 1_743_422_400,
    });
  });

  test("rejects malformed headers", async () => {
    const result = await verifyWebhookSignature(
      "{}",
      "sha256=bad",
      "whsec_test"
    );

    expect(result.isValid).toBe(false);
    expect(result.reason).toBe("invalid_header");
  });

  test("rejects stale timestamps", async () => {
    const payload = JSON.stringify(buildEvent());
    const header = await signWebhookPayload(payload, "whsec_test", 100);

    const result = await verifyWebhookSignature(payload, header, "whsec_test", {
      now: 1_000,
      toleranceSeconds: 60,
    });

    expect(result.isValid).toBe(false);
    expect(result.reason).toBe("timestamp_out_of_tolerance");
  });

  test("rejects mismatched HMAC values", async () => {
    const payload = JSON.stringify(buildEvent());
    const header = await signWebhookPayload(payload, "whsec_one", 1_743_422_400);

    const result = await verifyWebhookSignature(payload, header, "whsec_two", {
      now: 1_743_422_450,
    });

    expect(result.isValid).toBe(false);
    expect(result.reason).toBe("signature_mismatch");
  });

  test("returns the parsed timestamp when rejecting a stale signature", async () => {
    const payload = JSON.stringify(buildEvent());
    const header = await signWebhookPayload(payload, "whsec_test", 1_700_000_000);

    const result = await verifyWebhookSignature(payload, header, "whsec_test", {
      now: 1_700_001_000,
      toleranceSeconds: 60,
    });

    expect(result.timestamp).toBe(1_700_000_000);
  });
});

describe("reducePerkEntitlement", () => {
  test("applies a first activation event", () => {
    const next = reducePerkEntitlement(null, buildEvent());

    expect(next).toMatchObject({
      partnerUserKey: "user_1",
      perkId: "perk_1",
      claimId: "claim_1",
      status: "active",
      reason: "claimed",
      lastEventId: "evt_1",
    });
  });

  test("ignores duplicate event ids", () => {
    const current = reducePerkEntitlement(null, buildEvent());
    const next = reducePerkEntitlement(current, buildEvent());

    expect(next).toBe(current);
  });

  test("ignores older events", () => {
    const current = reducePerkEntitlement(null, buildEvent());
    const older = buildEvent({
      id: "evt_older",
      createdAt: "2026-03-31T11:59:59.000Z",
      type: "perk.revoked",
      data: {
        ...buildEvent().data,
        entitlement: {
          status: "inactive",
          reason: "balance_below_threshold",
        },
      },
    });

    const next = reducePerkEntitlement(current, older);

    expect(next).toBe(current);
    expect(next.status).toBe("active");
  });

  test("applies reactivation and preserves the previous claim linkage from the event", () => {
    const current = reducePerkEntitlement(null, buildEvent());
    const reactivated = buildEvent({
      id: "evt_2",
      type: "perk.reactivated",
      createdAt: "2026-03-31T13:00:00.000Z",
      data: {
        ...buildEvent().data,
        claim: {
          id: "claim_2",
          attestationUid: "0xdef",
          previousClaimId: "claim_1",
        },
        entitlement: {
          status: "active",
          reason: "reactivated",
        },
      },
    });

    const next = reducePerkEntitlement(current, reactivated);

    expect(next.claimId).toBe("claim_2");
    expect(reactivated.data.claim.previousClaimId).toBe("claim_1");
    expect(next.status).toBe("active");
    expect(next.reason).toBe("reactivated");
  });

  test("applies a revocation event to mark the entitlement inactive", () => {
    const current = reducePerkEntitlement(null, buildEvent());
    const revoked = buildEvent({
      id: "evt_3",
      type: "perk.revoked",
      createdAt: "2026-03-31T12:30:00.000Z",
      data: {
        ...buildEvent().data,
        entitlement: {
          status: "inactive",
          reason: "balance_below_threshold",
        },
      },
    });

    const next = reducePerkEntitlement(current, revoked);

    expect(next.status).toBe("inactive");
    expect(next.reason).toBe("balance_below_threshold");
    expect(next.lastEventId).toBe("evt_3");
  });
});

describe("buildPerkWebhookData", () => {
  test("includes verification session correlation details", () => {
    const data = buildPerkWebhookData({
      perk: buildEvent().data.perk,
      subject: buildEvent().data.subject,
      claim: buildEvent().data.claim,
      entitlement: buildEvent().data.entitlement,
      balance: buildEvent().data.balance,
      verificationSession: {
        sessionId: "session_1",
        metadata: "berkshire-demo",
      },
    });

    expect(data.verificationSession).toEqual({
      sessionId: "session_1",
      metadata: "berkshire-demo",
    });
  });
});

describe("XPerxPartnerClient", () => {
  test("constructs a verified webhook event from a Headers instance", async () => {
    const event = buildEvent();
    const payload = JSON.stringify(event);
    const signature = await signWebhookPayload(payload, "whsec_test", 1_743_422_400);
    const client = new XPerxPartnerClient({
      apiKey: "sk_live_test",
      webhookSecret: "whsec_test",
      baseUrl: "http://backend.test/v1",
    });

    const parsed = await client.constructWebhookEvent({
      rawBody: payload,
      headers: new Headers({
        "X-XPerx-Signature": signature,
      }),
      now: 1_743_422_450,
    });

    expect(parsed.id).toBe(event.id);
    expect(isPerkWebhookEnvelope(parsed)).toBe(true);
  });

  test("throws when the signature header is missing", async () => {
    const client = new XPerxPartnerClient({
      apiKey: "sk_live_test",
      webhookSecret: "whsec_test",
    });

    expect(
      client.constructWebhookEvent({
        rawBody: JSON.stringify(buildEvent()),
        headers: {},
      })
    ).rejects.toThrow("Missing x-xperx-signature header");
  });

  test("throws when the payload is not a valid webhook envelope", async () => {
    const rawBody = JSON.stringify({ hello: "world" });
    const signature = await signWebhookPayload(rawBody, "whsec_test", 1_743_422_400);
    const client = new XPerxPartnerClient({
      apiKey: "sk_live_test",
      webhookSecret: "whsec_test",
    });

    expect(
      client.constructWebhookEvent({
        rawBody,
        headers: {
          "x-xperx-signature": signature,
        },
        now: 1_743_422_450,
      })
    ).rejects.toThrow("Invalid xPerx webhook payload");
  });

  test("throws when verifyPerk receives a non-ok response", async () => {
    const client = new XPerxPartnerClient({
      apiKey: "sk_live_test",
      webhookSecret: "whsec_test",
      baseUrl: "http://backend.test/v1",
      fetch: (async () => new Response("nope", { status: 401 })) as unknown as typeof fetch,
    });

    expect(client.verifyPerk("0xatt")).rejects.toThrow(
      "xPerx verification failed with status 401"
    );
  });

  test("creates a verification session through the partner SDK", async () => {
    let capturedRequest: Request | null = null;
    const client = new XPerxPartnerClient({
      apiKey: "sk_live_test",
      webhookSecret: "whsec_test",
      baseUrl: "http://backend.test/v1",
      fetch: (async (input, init) => {
        capturedRequest = new Request(input, init);
        return Response.json({
          sessionId: "sess_1",
          status: "pending",
          qrUrl: "https://app.castar.io/verify/sess_1?t=nonce_1",
          qrContent: "https://app.castar.io/verify/sess_1?t=nonce_1",
          expiresAt: "2026-04-01T12:05:00.000Z",
          metadata: "demo",
        });
      }) as unknown as typeof fetch,
    });

    const session = await client.createVerificationSession({
      metadata: "demo",
    });

    expect(session.sessionId).toBe("sess_1");
    expect(capturedRequest?.method).toBe("POST");
    expect(capturedRequest?.headers.get("authorization")).toBe(
      "Bearer sk_live_test"
    );
  });

  test("reads a verification session through the partner SDK", async () => {
    let capturedUrl = "";
    const client = new XPerxPartnerClient({
      apiKey: "sk_live_test",
      webhookSecret: "whsec_test",
      baseUrl: "http://backend.test/v1",
      fetch: (async (input) => {
        capturedUrl = typeof input === "string" ? input : input.toString();
        return Response.json({
          sessionId: "sess_1",
          status: "verified",
          expiresAt: "2026-04-01T12:05:00.000Z",
          verification: {
            attestationUID: "0xatt",
            txHash: "0xtx",
            walletAddress: "0x00000000000000000000000000000000000000aa",
            claimId: "claim_1",
            perkId: "perk_1",
            verifiedAt: "2026-04-01T12:01:00.000Z",
          },
        });
      }) as unknown as typeof fetch,
    });

    const session = await client.getVerificationSession("sess_1");

    expect(session.status).toBe("verified");
    expect(capturedUrl).toBe("http://backend.test/v1/verify/sessions/sess_1");
  });

  test("cancels a verification session through the partner SDK", async () => {
    let capturedMethod = "";
    const client = new XPerxPartnerClient({
      apiKey: "sk_live_test",
      webhookSecret: "whsec_test",
      baseUrl: "http://backend.test/v1",
      fetch: (async (_input, init) => {
        capturedMethod = init?.method ?? "GET";
        return new Response(null, { status: 204 });
      }) as unknown as typeof fetch,
    });

    await client.cancelVerificationSession("sess_1");

    expect(capturedMethod).toBe("DELETE");
  });
});
