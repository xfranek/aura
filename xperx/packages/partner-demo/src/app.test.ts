import { beforeEach, describe, expect, test } from "bun:test";
import {
  PERK_WEBHOOK_API_VERSION,
  signWebhookPayload,
  type PerkWebhookEnvelope,
} from "@xperx/partner-sdk";
import { createApp, type TransferSender } from "./app";
import type { DemoEnv } from "./config";
import { DemoStore } from "./storage";

function buildEnv(): DemoEnv {
  return {
    host: "127.0.0.1",
    port: 4000,
    publicBaseUrl: "http://localhost:4000",
    dbPath: ":memory:",
    backendBaseUrl: "http://backend.test/v1",
    seededPartnerSecretKey: "sk_live_seeded",
    rpcUrl: null,
    walletAKey: null,
    walletBKey: null,
    tokenAddress: null,
    chainId: 763373,
  };
}

function buildEvent(overrides?: Partial<PerkWebhookEnvelope>): PerkWebhookEnvelope {
  return {
    id: "evt_partner_demo",
    type: "perk.activated",
    apiVersion: PERK_WEBHOOK_API_VERSION,
    createdAt: "2026-03-31T18:00:00.000Z",
    data: {
      perk: {
        id: "perk_1",
        partnerId: "partner_1",
        name: "Founders Cabin Upgrade",
        description: null,
        benefitType: "travel",
        benefitValue: "suite",
        tokenSymbol: "TSLAx",
        tokenAddress: "0x0000000000000000000000000000000000000001",
        chain: 763373,
        minBalance: "100",
        minHoldDays: 7,
        onChainPerkId: 1,
      },
      subject: {
        userId: "user_123",
        walletAddress: "0x00000000000000000000000000000000000000aa",
      },
      claim: {
        id: "claim_123",
        attestationUid: "0xabc123",
        previousClaimId: null,
      },
      entitlement: {
        status: "active",
        reason: "claimed",
      },
      balance: {
        current: "150",
        required: "100",
        previous: null,
      },
      transaction: {
        claimTxHash: "0xclaimtx",
        transferTxHash: null,
      },
      verificationSession: {
        sessionId: null,
        metadata: null,
      },
      timestamps: {
        claimedAt: "2026-03-31T18:00:00.000Z",
        revokedAt: null,
        reactivatedAt: null,
        reactivationEligibleAt: null,
      },
    },
    ...overrides,
  };
}

function asFetch(
  handler: (
    input: URL | RequestInfo,
    init?: RequestInit | BunFetchRequestInit
  ) => Promise<Response>
): typeof fetch {
  return handler as typeof fetch;
}

function buildMockTransferSender(): TransferSender {
  return {
    walletA: "0x00000000000000000000000000000000000000aa",
    walletB: "0x00000000000000000000000000000000000000bb",
    tokenAddress: "0x0000000000000000000000000000000000000001",
    chainId: 763373,
    async send(direction) {
      const from = direction === "revoke" ? this.walletA : this.walletB;
      const to = direction === "revoke" ? this.walletB : this.walletA;
      return {
        hash: "0x" + "ab".repeat(32),
        from,
        to,
        blockNumber: 100,
      };
    },
  };
}

describe("partner demo routes", () => {
  let store: DemoStore;

  beforeEach(() => {
    store = new DemoStore(":memory:");
  });

  test("connect stores verified partner credentials", async () => {
    const app = createApp({
      env: buildEnv(),
      store,
      fetchImpl: asFetch(async (input, init) => {
        const url = typeof input === "string" ? input : input.toString();
        expect(url).toBe("http://backend.test/v1/auth/partner");
        expect(init?.method).toBe("POST");

        return Response.json({
          token: "jwt_partner_token",
          partnerId: "partner_1",
        });
      }),
    });

    const response = await app.fetch(
      new Request("http://demo.test/api/connect", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          mode: "manual",
          backendBaseUrl: "http://backend.test/v1",
          partnerSecretKey: "sk_live_manual",
        }),
      })
    );

    expect(response.status).toBe(200);
    const config = store.getConfig();
    expect(config?.partnerSecretKey).toBe("sk_live_manual");
    expect(config?.partnerId).toBe("partner_1");
  });

  test("webhook rejects invalid signatures and keeps projection empty", async () => {
    store.saveConfig({
      backendBaseUrl: "http://backend.test/v1",
      partnerSecretKey: "sk_live_manual",
      webhookSecret: "whsec_valid",
    });

    const app = createApp({
      env: buildEnv(),
      store,
    });

    const payload = JSON.stringify(buildEvent());
    const response = await app.fetch(
      new Request("http://demo.test/webhook", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-XPerx-Signature": `t=${Math.floor(Date.now() / 1000)},v1=bad`,
        },
        body: payload,
      })
    );

    expect(response.status).toBe(400);
    expect(store.listEntitlements()).toHaveLength(0);
    expect(store.listWebhookInbox()[0]?.verificationReason).toBe("signature_mismatch");
  });

  test("webhook accepts valid signatures and projects entitlement state", async () => {
    store.saveConfig({
      backendBaseUrl: "http://backend.test/v1",
      partnerSecretKey: "sk_live_manual",
      webhookSecret: "whsec_valid",
    });

    const fixedNow = new Date("2026-03-31T18:00:10.000Z");
    const timestamp = Math.floor(fixedNow.getTime() / 1000);
    const payload = JSON.stringify(buildEvent());
    const signature = await signWebhookPayload(payload, "whsec_valid", timestamp);

    const app = createApp({
      env: buildEnv(),
      store,
      now: () => fixedNow,
    });

    const response = await app.fetch(
      new Request("http://demo.test/webhook", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-XPerx-Signature": signature,
          "X-XPerx-Webhook-Id": "evt_partner_demo",
          "X-XPerx-Webhook-Version": PERK_WEBHOOK_API_VERSION,
        },
        body: payload,
      })
    );

    expect(response.status).toBe(200);
    expect(store.listEntitlements()).toHaveLength(1);
    expect(store.listEntitlements()[0]?.status).toBe("active");
    expect(store.listWebhookInbox()[0]?.applyStatus).toBe("applied");
  });

  test("verify route proxies the partner verification call and stores history", async () => {
    store.saveConfig({
      backendBaseUrl: "http://backend.test/v1",
      partnerSecretKey: "sk_live_manual",
    });

    const app = createApp({
      env: buildEnv(),
      store,
      fetchImpl: asFetch(async (input, init) => {
        const url = typeof input === "string" ? input : input.toString();
        expect(url).toBe("http://backend.test/v1/verify/0xatt");
        expect(init?.headers).toEqual({
          Authorization: "Bearer sk_live_manual",
        });

        return Response.json({
          valid: true,
          currentBalance: 120,
          requiredBalance: 100,
          tokenSymbol: "TSLAx",
          walletAddress: "0xwallet",
          status: "active",
        });
      }),
    });

    const response = await app.fetch(
      new Request("http://demo.test/api/verify-attestation", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          attestationUid: "0xatt",
        }),
      })
    );

    expect(response.status).toBe(200);
    expect(store.listVerifications()).toHaveLength(1);
    expect(store.listVerifications()[0]?.ok).toBe(true);
  });

  test("seeded connect uses the configured seeded partner key", async () => {
    const app = createApp({
      env: buildEnv(),
      store,
      fetchImpl: asFetch(async (_input, init) => {
        const parsed = JSON.parse(String(init?.body));
        expect(parsed.apiKey).toBe("sk_live_seeded");

        return Response.json({
          token: "jwt_seeded",
          partnerId: "partner_seeded",
        });
      }),
    });

    const response = await app.fetch(
      new Request("http://demo.test/api/connect", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          mode: "seeded",
          backendBaseUrl: "http://backend.test/v1",
        }),
      })
    );

    expect(response.status).toBe(200);
    expect(store.getConfig()?.partnerSecretKey).toBe("sk_live_seeded");
  });

  test("failed connect persists the last connection error", async () => {
    const app = createApp({
      env: buildEnv(),
      store,
      fetchImpl: asFetch(async () => {
        return Response.json(
          {
            error: {
              message: "partner auth rejected",
            },
          },
          { status: 401 }
        );
      }),
    });

    const response = await app.fetch(
      new Request("http://demo.test/api/connect", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          mode: "manual",
          backendBaseUrl: "http://backend.test/v1",
          partnerSecretKey: "sk_live_bad",
        }),
      })
    );

    expect(response.status).toBe(502);
    expect(store.getConfig()?.lastConnectionError).toBe("partner auth rejected");
  });

  test("api state returns the suggested webhook URL and masked secrets", async () => {
    store.saveConfig({
      backendBaseUrl: "http://backend.test/v1",
      partnerSecretKey: "sk_live_1234567890",
      webhookSecret: "whsec_1234567890",
      registeredWebhookUrl: "http://localhost:4000/webhook",
      partnerId: "partner_1",
      connectedAt: "2026-03-31T19:00:00.000Z",
    });

    const app = createApp({
      env: buildEnv(),
      store,
    });

    const response = await app.fetch(
      new Request("http://demo.test/api/state", {
        method: "GET",
      })
    );

    const payload = await response.json();
    expect(response.status).toBe(200);
    expect(payload.config.suggestedWebhookUrl).toBe("http://localhost:4000/webhook");
    expect(payload.config.partnerSecretPreview).toContain("••••");
    expect(payload.config.webhookSecretPreview).toContain("••••");
  });

  test("register webhook stores the returned webhook secret and URL", async () => {
    store.saveConfig({
      backendBaseUrl: "http://backend.test/v1",
      partnerSecretKey: "sk_live_manual",
      partnerId: "partner_1",
    });

    const app = createApp({
      env: buildEnv(),
      store,
      fetchImpl: asFetch(async (input, init) => {
        expect(typeof input === "string" ? input : input.toString()).toBe(
          "http://backend.test/v1/partners/webhooks"
        );
        expect(init?.headers).toEqual({
          "Content-Type": "application/json",
          Authorization: "Bearer sk_live_manual",
        });
        expect(JSON.parse(String(init?.body))).toEqual({
          url: "http://localhost:4000/webhook",
        });

        return Response.json({
          webhookSecret: "whsec_registered",
        });
      }),
    });

    const response = await app.fetch(
      new Request("http://demo.test/api/register-webhook", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          webhookUrl: "http://localhost:4000/webhook",
        }),
      })
    );

    expect(response.status).toBe(200);
    expect(store.getConfig()?.webhookSecret).toBe("whsec_registered");
    expect(store.getConfig()?.registeredWebhookUrl).toBe("http://localhost:4000/webhook");
  });

  test("verify failure is recorded in local history", async () => {
    store.saveConfig({
      backendBaseUrl: "http://backend.test/v1",
      partnerSecretKey: "sk_live_manual",
    });

    const app = createApp({
      env: buildEnv(),
      store,
      fetchImpl: asFetch(async () => new Response("nope", { status: 401 })),
    });

    const response = await app.fetch(
      new Request("http://demo.test/api/verify-attestation", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          attestationUid: "0xbad",
        }),
      })
    );

    expect(response.status).toBe(502);
    expect(store.listVerifications()).toHaveLength(1);
    expect(store.listVerifications()[0]?.ok).toBe(false);
    expect(store.listVerifications()[0]?.attestationUid).toBe("0xbad");
  });

  test("transfer sends on-chain tx and stores the run", async () => {
    const app = createApp({
      env: buildEnv(),
      store,
      transferSender: buildMockTransferSender(),
    });

    const response = await app.fetch(
      new Request("http://demo.test/api/transfer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ direction: "revoke" }),
      })
    );

    expect(response.status).toBe(200);
    const body = (await response.json()) as { sent: boolean; hash: string };
    expect(body.sent).toBe(true);
    expect(body.hash).toStartWith("0x");
    expect(store.listSimulations()).toHaveLength(1);
    expect(store.listSimulations()[0]?.ok).toBe(true);
  });

  test("transfer is disabled without chain config", async () => {
    const app = createApp({
      env: buildEnv(),
      store,
      transferSender: null,
    });

    const response = await app.fetch(
      new Request("http://demo.test/api/transfer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ direction: "revoke" }),
      })
    );

    expect(response.status).toBe(503);
    expect(store.listSimulations()).toHaveLength(0);
  });

  test("transfer stores correlation fields", async () => {
    const app = createApp({
      env: buildEnv(),
      store,
      transferSender: buildMockTransferSender(),
    });

    await app.fetch(
      new Request("http://demo.test/api/transfer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ direction: "revoke" }),
      })
    );

    const sim = store.listSimulations()[0];
    expect(sim?.corrChain).toBe("763373");
    expect(sim?.corrToken).toBe("0x0000000000000000000000000000000000000001");
    expect(sim?.corrFrom).toBe("0x00000000000000000000000000000000000000aa");
    expect(sim?.corrTo).toBe("0x00000000000000000000000000000000000000bb");
    expect(sim?.matchedInboxId).toBeNull();
  });

  test("webhook matches to pending transfer", async () => {
    store.saveConfig({
      backendBaseUrl: "http://backend.test/v1",
      partnerSecretKey: "sk_live_manual",
      webhookSecret: "whsec_valid",
    });

    const fixedNow = new Date("2026-03-31T18:00:10.000Z");
    const app = createApp({
      env: buildEnv(),
      store,
      transferSender: buildMockTransferSender(),
      now: () => fixedNow,
    });

    await app.fetch(
      new Request("http://demo.test/api/transfer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ direction: "revoke" }),
      })
    );

    const event = buildEvent();
    const payload = JSON.stringify(event);
    const signature = await signWebhookPayload(
      payload,
      "whsec_valid",
      Math.floor(fixedNow.getTime() / 1000)
    );

    await app.fetch(
      new Request("http://demo.test/webhook", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-XPerx-Signature": signature,
        },
        body: payload,
      })
    );

    const sim = store.listSimulations()[0];
    expect(sim?.matchedInboxId).not.toBeNull();
    expect(sim?.matchedAt).not.toBeNull();
  });

  test("webhook does not match unrelated transfer", async () => {
    store.saveConfig({
      backendBaseUrl: "http://backend.test/v1",
      partnerSecretKey: "sk_live_manual",
      webhookSecret: "whsec_valid",
    });

    const fixedNow = new Date("2026-03-31T18:00:10.000Z");
    const sender = buildMockTransferSender();
    sender.tokenAddress = "0xdifferenttoken";
    const app = createApp({
      env: buildEnv(),
      store,
      transferSender: sender,
      now: () => fixedNow,
    });

    await app.fetch(
      new Request("http://demo.test/api/transfer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ direction: "revoke" }),
      })
    );

    const event = buildEvent();
    const payload = JSON.stringify(event);
    const signature = await signWebhookPayload(
      payload,
      "whsec_valid",
      Math.floor(fixedNow.getTime() / 1000)
    );

    await app.fetch(
      new Request("http://demo.test/webhook", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-XPerx-Signature": signature,
        },
        body: payload,
      })
    );

    const sim = store.listSimulations()[0];
    expect(sim?.matchedInboxId).toBeNull();
  });

  test("state endpoint includes trace status for transfers", async () => {
    const fixedNow = new Date("2026-03-31T18:00:10.000Z");
    const app = createApp({
      env: buildEnv(),
      store,
      transferSender: buildMockTransferSender(),
      now: () => fixedNow,
    });

    await app.fetch(
      new Request("http://demo.test/api/transfer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ direction: "revoke" }),
      })
    );

    const stateRes = await app.fetch(new Request("http://demo.test/api/state"));
    const state = (await stateRes.json()) as { simulations: Array<{ trace: { status: string } }> };
    expect(state.simulations[0]?.trace.status).toBe("waiting");

    const timedOut = createApp({
      env: buildEnv(),
      store,
      transferSender: buildMockTransferSender(),
      now: () => new Date("2026-03-31T18:01:00.000Z"),
    });
    const laterRes = await timedOut.fetch(new Request("http://demo.test/api/state"));
    const laterState = (await laterRes.json()) as { simulations: Array<{ trace: { status: string } }> };
    expect(laterState.simulations[0]?.trace.status).toBe("timeout");
  });

  test("failed transfer has trace status error", async () => {
    const sender = buildMockTransferSender();
    sender.send = async () => {
      throw new Error("insufficient funds");
    };

    const app = createApp({
      env: buildEnv(),
      store,
      transferSender: sender,
    });

    await app.fetch(
      new Request("http://demo.test/api/transfer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ direction: "revoke" }),
      })
    );

    const stateRes = await app.fetch(new Request("http://demo.test/api/state"));
    const state = (await stateRes.json()) as { simulations: Array<{ trace: { status: string } }> };
    expect(state.simulations[0]?.trace.status).toBe("error");
  });

  test("webhook stores rejected deliveries when no webhook secret is configured", async () => {
    const app = createApp({
      env: buildEnv(),
      store,
    });

    const response = await app.fetch(
      new Request("http://demo.test/webhook", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(buildEvent()),
      })
    );

    expect(response.status).toBe(503);
    expect(store.listWebhookInbox()[0]?.verificationReason).toBe(
      "webhook_secret_missing"
    );
  });

  test("webhook rejects invalid payloads even when the signature is valid", async () => {
    store.saveConfig({
      backendBaseUrl: "http://backend.test/v1",
      partnerSecretKey: "sk_live_manual",
      webhookSecret: "whsec_valid",
    });

    const fixedNow = new Date("2026-03-31T18:00:10.000Z");
    const rawBody = JSON.stringify({ hello: "world" });
    const signature = await signWebhookPayload(
      rawBody,
      "whsec_valid",
      Math.floor(fixedNow.getTime() / 1000)
    );

    const app = createApp({
      env: buildEnv(),
      store,
      now: () => fixedNow,
    });

    const response = await app.fetch(
      new Request("http://demo.test/webhook", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-XPerx-Signature": signature,
        },
        body: rawBody,
      })
    );

    expect(response.status).toBe(400);
    expect(store.listWebhookInbox()[0]?.verificationReason).toBe("invalid_payload");
  });

  test("webhook ignores duplicate event ids without double-applying state", async () => {
    store.saveConfig({
      backendBaseUrl: "http://backend.test/v1",
      partnerSecretKey: "sk_live_manual",
      webhookSecret: "whsec_valid",
    });

    const firstNow = new Date("2026-03-31T18:00:10.000Z");
    const payload = JSON.stringify(buildEvent());
    const signature = await signWebhookPayload(
      payload,
      "whsec_valid",
      Math.floor(firstNow.getTime() / 1000)
    );

    const app = createApp({
      env: buildEnv(),
      store,
      now: () => firstNow,
    });

    const request = new Request("http://demo.test/webhook", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-XPerx-Signature": signature,
      },
      body: payload,
    });

    const first = await app.fetch(request);
    const second = await app.fetch(
      new Request("http://demo.test/webhook", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-XPerx-Signature": signature,
        },
        body: payload,
      })
    );

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(store.listEntitlements()).toHaveLength(1);
    expect(store.listWebhookInbox()).toHaveLength(2);
    expect(store.listWebhookInbox().some((entry) => entry.applyStatus === "ignored")).toBe(
      true
    );
  });

  test("older webhook events do not overwrite newer projected state", async () => {
    store.saveConfig({
      backendBaseUrl: "http://backend.test/v1",
      partnerSecretKey: "sk_live_manual",
      webhookSecret: "whsec_valid",
    });

    const active = buildEvent({
      id: "evt_newer",
      createdAt: "2026-03-31T18:00:00.000Z",
    });
    const revokedOlder = buildEvent({
      id: "evt_older",
      type: "perk.revoked",
      createdAt: "2026-03-31T17:00:00.000Z",
      data: {
        ...buildEvent().data,
        entitlement: {
          status: "inactive",
          reason: "balance_below_threshold",
        },
      },
    });

    const app = createApp({
      env: buildEnv(),
      store,
      now: () => new Date("2026-03-31T18:00:10.000Z"),
    });

    for (const event of [active, revokedOlder]) {
      const payload = JSON.stringify(event);
      const signature = await signWebhookPayload(
        payload,
        "whsec_valid",
        Math.floor(new Date("2026-03-31T18:00:10.000Z").getTime() / 1000)
      );

      await app.fetch(
        new Request("http://demo.test/webhook", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-XPerx-Signature": signature,
          },
          body: payload,
        })
      );
    }

    expect(store.listEntitlements()).toHaveLength(1);
    expect(store.listEntitlements()[0]?.status).toBe("active");
    expect(store.listWebhookInbox().some((entry) => entry.applyStatus === "ignored")).toBe(
      true
    );
  });
});
