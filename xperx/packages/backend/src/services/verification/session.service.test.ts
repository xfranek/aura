import { beforeEach, describe, expect, test } from "bun:test";
import { VerificationSessionService } from "./session.service";

function createMockDb() {
  const state = {
    insertedSession: null as any,
    sessionById: new Map<string, any>(),
    perk: null as any,
  };

  return {
    state,
    query: {
      perks: {
        findFirst: async () => state.perk,
      },
      verificationSessions: {
        findFirst: async ({ where }: any) => {
          const sessionId = where?.right?.value;
          if (sessionId && state.sessionById.has(sessionId)) {
            return state.sessionById.get(sessionId) ?? null;
          }
          if (state.sessionById.size === 1) {
            return [...state.sessionById.values()][0] ?? null;
          }
          return null;
        },
      },
    },
    insert() {
      return {
        values: (value: any) => ({
          returning: async () => {
            const inserted = {
              id: "session_1",
              partnerId: value.partnerId,
              perkId: value.perkId,
              status: "pending",
              nonce: value.nonce,
              shortCode: value.shortCode ?? null,
              ttlSeconds: value.ttlSeconds,
              metadata: value.metadata,
              expiresAt: value.expiresAt,
              attestationUid: null,
              txHash: null,
              walletAddress: null,
              claimId: null,
              verifiedAt: null,
              errorCode: null,
              errorMessage: null,
            };
            state.insertedSession = inserted;
            state.sessionById.set(inserted.id, inserted);
            return [inserted];
          },
        }),
      };
    },
    update() {
      return {
        set: (values: Record<string, unknown>) => ({
          where: async ({ right }: any) => {
            const sessionId = right?.value;
            const existing = state.sessionById.get(sessionId);
            if (existing) {
              state.sessionById.set(sessionId, { ...existing, ...values });
            }
            return [];
          },
        }),
      };
    },
  };
}

function createMockRedis() {
  const values = new Map<string, string>();
  return {
    values,
    async setex(key: string, _ttl: number, value: string) {
      values.set(key, value);
      return "OK";
    },
    async get(key: string) {
      return values.get(key) ?? null;
    },
    async del(key: string) {
      values.delete(key);
      return 1;
    },
    async incr(key: string) {
      const next = Number(values.get(key) ?? "0") + 1;
      values.set(key, String(next));
      return next;
    },
  };
}

describe("VerificationSessionService embed sessions", () => {
  let db: ReturnType<typeof createMockDb>;
  let redis: ReturnType<typeof createMockRedis>;
  let service: VerificationSessionService;

  beforeEach(() => {
    db = createMockDb();
    redis = createMockRedis();
    service = new VerificationSessionService(
      db as any,
      redis as any,
      {} as any,
      {} as any
    );
  });

  test("createEmbedSession returns a scoped session token for browser polling", async () => {
    const session = await service.createEmbedSession("partner_1", {
      metadata: "berkshire-demo",
      ttlSeconds: 120,
    });

    expect(session.sessionId).toBe("session_1");
    expect(session.status).toBe("pending");
    expect(session.qrUrl).toContain("/verify/session_1?t=");
    expect(session.shortCode).toMatch(/^\d{6}$/);
    expect(session.sessionToken).toBeString();

    const polled = await service.getPublicSession(
      session.sessionId,
      session.sessionToken
    );

    expect(polled).toEqual({
      sessionId: "session_1",
      status: "pending",
      shortCode: db.state.insertedSession.shortCode,
      expiresAt: db.state.insertedSession.expiresAt.toISOString(),
      metadata: "berkshire-demo",
    });
  });

  test("getPublicSession rejects a token for another session", async () => {
    const session = await service.createEmbedSession("partner_1", {});

    db.state.sessionById.set("session_2", {
      ...db.state.insertedSession,
      id: "session_2",
    });

    await expect(
      service.getPublicSession("session_2", session.sessionToken)
    ).rejects.toMatchObject({
      code: "UNAUTHORIZED",
      statusCode: 401,
    });
  });

  test("submitScan passes verification session correlation into claimPerk", async () => {
    const claimCalls: any[] = [];
    service = new VerificationSessionService(
      db as any,
      redis as any,
      {
        claimPerk: async (params: Record<string, unknown>) => {
          claimCalls.push(params);
          return {
            claimId: "claim_1",
            attestationUID: "0xabc",
            txHash: "0xtx",
          };
        },
      } as any,
      {} as any
    );

    const expiresAt = new Date(Date.now() + 60_000);
    db.state.perk = {
      id: "perk_1",
      name: "Berkshire Shareholder Pricing",
      benefitType: "retail",
      benefitValue: "pricing",
    };
    db.state.sessionById.set("session_scan_1", {
      id: "session_scan_1",
      partnerId: "partner_1",
      perkId: "perk_1",
      status: "pending",
      nonce: "scan_nonce_1",
      shortCode: "123456",
      metadata: "berkshire-demo",
      expiresAt,
      attestationUid: null,
      txHash: null,
      walletAddress: null,
      claimId: null,
      verifiedAt: null,
      errorCode: null,
      errorMessage: null,
    });
    await redis.setex("session:nonce:scan_nonce_1", 60, "session_scan_1");

    const result = await service.submitScan("session_scan_1", "user_1", {
      nonce: "scan_nonce_1",
      walletAddress: "0x00000000000000000000000000000000000000aa",
      chain: 763373,
    });

    expect(result.status).toBe("verified");
    expect(claimCalls).toHaveLength(1);
    expect(claimCalls[0]).toMatchObject({
      userId: "user_1",
      perkId: "perk_1",
      verificationSession: {
        sessionId: "session_scan_1",
        metadata: "berkshire-demo",
      },
    });
  });

  test("submitScanByCode resolves the session and clears the short code mapping", async () => {
    const claimCalls: any[] = [];
    service = new VerificationSessionService(
      db as any,
      redis as any,
      {
        claimPerk: async (params: Record<string, unknown>) => {
          claimCalls.push(params);
          return {
            claimId: "claim_code_1",
            attestationUID: "0xcode",
            txHash: "0xtxcode",
          };
        },
      } as any,
      {} as any
    );

    const expiresAt = new Date(Date.now() + 60_000);
    db.state.perk = {
      id: "perk_1",
      name: "Berkshire Shareholder Pricing",
      benefitType: "retail",
      benefitValue: "pricing",
    };
    db.state.sessionById.set("session_code_1", {
      id: "session_code_1",
      partnerId: "partner_1",
      perkId: "perk_1",
      status: "pending",
      nonce: "scan_nonce_code_1",
      shortCode: "654321",
      metadata: "berkshire-demo",
      expiresAt,
      attestationUid: null,
      txHash: null,
      walletAddress: null,
      claimId: null,
      verifiedAt: null,
      errorCode: null,
      errorMessage: null,
    });
    await redis.setex("session:nonce:scan_nonce_code_1", 60, "session_code_1");
    await redis.setex("session:code:654321", 60, "session_code_1");

    const result = await service.submitScanByCode("user_1", {
      code: "654321",
      walletAddress: "0x00000000000000000000000000000000000000aa",
      chain: 763373,
    });

    expect(result).toMatchObject({
      status: "verified",
      claim: {
        id: "claim_code_1",
        attestationUID: "0xcode",
      },
    });
    expect(claimCalls).toHaveLength(1);
    expect(redis.values.has("session:code:654321")).toBe(false);
  });
});
