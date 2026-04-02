import { beforeAll, describe, expect, test } from "bun:test";
import { Elysia } from "elysia";
import { SignJWT } from "jose";

process.env.DATABASE_URL ??= "postgres://test:test@localhost:5432/test";
process.env.RPC_URL ??= "https://rpc.test";
process.env.ATTESTATION_SIGNER_PRIVATE_KEY ??=
  "0x1111111111111111111111111111111111111111111111111111111111111111";
process.env.JWT_SECRET ??= "test-jwt-secret";
process.env.BACKEND_WEBHOOK_SECRET ??= "test-webhook-secret";

let errorHandler: Awaited<typeof import("../utils/errors")>["errorHandler"];
let sessionRoutes: Awaited<typeof import("./session.routes")>["sessionRoutes"];
let publicSessionToken = "";

function buildApp(overrides?: {
  partnerAuthService?: Record<string, any>;
  sessionService?: Record<string, any>;
}) {
  const sessionService = {
    createSession: async () => ({ sessionId: "unused" }),
    getSession: async () => ({ sessionId: "unused" }),
    submitScan: async () => ({ status: "verified" }),
    submitScanByCode: async () => ({ status: "verified" }),
    cancelSession: async () => undefined,
    createEmbedSession: async (_partnerId: string, options: Record<string, unknown>) => ({
      sessionId: "session_embed_1",
      status: "pending",
      qrUrl: "https://app.castar.io/verify/session_embed_1?t=nonce",
      qrContent: "https://app.castar.io/verify/session_embed_1?t=nonce",
      shortCode: "123456",
      expiresAt: "2026-04-01T12:00:00.000Z",
      metadata: options.metadata ?? null,
      sessionToken: publicSessionToken,
    }),
    getPublicSession: async (sessionId: string, sessionToken: string) => ({
      sessionId,
      status: sessionToken === publicSessionToken ? "pending" : "failed",
      shortCode: "123456",
      expiresAt: "2026-04-01T12:00:00.000Z",
      metadata: "berkshire-demo",
    }),
    cancelPublicSession: async () => undefined,
    ...overrides?.sessionService,
  };

  const partnerAuthService = {
    authenticate: async () => ({ token: "jwt_partner", partnerId: "partner_secret" }),
    authenticatePublishableKey: async (apiKey: string) => {
      if (apiKey !== "pk_live_demo.123") {
        throw new Error("Invalid publishable key");
      }
      return { partnerId: "partner_public" };
    },
    ...overrides?.partnerAuthService,
  };

  return new Elysia()
    .use(errorHandler)
    .use(sessionRoutes(sessionService as any, partnerAuthService as any));
}

describe("session routes", () => {
  beforeAll(async () => {
    ({ errorHandler } = await import("../utils/errors"));
    ({ sessionRoutes } = await import("./session.routes"));
    publicSessionToken = await new SignJWT({
      type: "partner_session",
      partnerId: "partner_public",
      sessionId: "session_embed_1",
    })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject("session_embed_1")
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(new TextEncoder().encode(process.env.JWT_SECRET!));
  });

  test("embed creation accepts a publishable key and returns a scoped token", async () => {
    const app = buildApp();
    const originalConsoleError = console.error;
    const errors: unknown[][] = [];
    console.error = (...args: unknown[]) => {
      errors.push(args);
    };

    try {
      const response = await app.handle(
        new Request("http://backend.test/verify/sessions/embed", {
          method: "POST",
          headers: {
            Authorization: "Bearer pk_live_demo.123",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            metadata: "berkshire-demo",
            ttlSeconds: 120,
          }),
        })
      );

      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toMatchObject({
        sessionId: "session_embed_1",
        sessionToken: publicSessionToken,
        metadata: "berkshire-demo",
        shortCode: "123456",
      });
      expect(errors).toHaveLength(0);
    } finally {
      console.error = originalConsoleError;
    }
  });

  test("public polling reads a single session via the scoped session token", async () => {
    const app = buildApp();
    const originalConsoleError = console.error;
    const errors: unknown[][] = [];
    console.error = (...args: unknown[]) => {
      errors.push(args);
    };

    try {
      const response = await app.handle(
        new Request("http://backend.test/verify/sessions/session_embed_1/public", {
          headers: {
            Authorization: `Bearer ${publicSessionToken}`,
          },
        })
      );

      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toEqual({
        sessionId: "session_embed_1",
        status: "pending",
        shortCode: "123456",
        expiresAt: "2026-04-01T12:00:00.000Z",
        metadata: "berkshire-demo",
      });
      expect(errors).toHaveLength(0);
    } finally {
      console.error = originalConsoleError;
    }
  });

  test("code scan submits a 6-digit code with user auth", async () => {
    const app = buildApp({
      sessionService: {
        submitScanByCode: async (_userId: string, params: { code: string }) => ({
          status: params.code === "123456" ? "verified" : "failed",
        }),
      },
    });

    const userToken = await new SignJWT({
      sub: "user_1",
      address: "0x00000000000000000000000000000000000000aa",
      chain: 763373,
      type: "user",
    })
      .setProtectedHeader({ alg: "HS256" })
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(new TextEncoder().encode(process.env.JWT_SECRET!));

    const response = await app.handle(
      new Request("http://backend.test/verify/sessions/code/scan", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${userToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          code: "123456",
        }),
      })
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      status: "verified",
    });
  });
});
