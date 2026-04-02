import { Elysia, t } from "elysia";
import type { VerificationSessionService } from "../services/verification/session.service";
import type { PartnerAuthService } from "../services/auth/partner-auth.service";
import {
  authPlugin,
  requirePartner,
  requireUser,
  type PartnerPayload,
  type UserPayload,
} from "../middleware/auth.middleware";
import { unauthorized } from "../utils/errors";

type AuthContext = {
  user: UserPayload | null;
  partner: PartnerPayload | null;
};

export function sessionRoutes(
  sessionService: VerificationSessionService,
  partnerAuthService: PartnerAuthService
) {
  return new Elysia({ prefix: "/verify/sessions" })
    .use(authPlugin(partnerAuthService))

    // Partner frontend creates an embed-safe QR verification session
    .post(
      "/embed",
      async ({ body, headers }) => {
        const auth = headers.authorization;
        if (!auth) throw unauthorized("Missing authorization");

        const publishableKey = auth.replace("Bearer ", "");
        const result = await partnerAuthService.authenticatePublishableKey(
          publishableKey
        );

        return sessionService.createEmbedSession(result.partnerId, {
          perkId: body.perkId,
          ttlSeconds: body.ttlSeconds,
          metadata: body.metadata,
        });
      },
      {
        body: t.Object({
          perkId: t.Optional(t.String()),
          ttlSeconds: t.Optional(t.Number({ minimum: 30, maximum: 900 })),
          metadata: t.Optional(t.String()),
        }),
        detail: {
          tags: ["Verify"],
          summary: "Create embed-safe QR verification session",
        },
      }
    )

    // Partner creates a QR verification session
    .post(
      "/",
      async (ctx) => {
        const { partner } = ctx as typeof ctx & AuthContext;
        requirePartner({ partner });

        return sessionService.createSession(partner!.partnerId, {
          perkId: ctx.body.perkId,
          ttlSeconds: ctx.body.ttlSeconds,
          metadata: ctx.body.metadata,
        });
      },
      {
        body: t.Object({
          perkId: t.Optional(t.String()),
          ttlSeconds: t.Optional(t.Number({ minimum: 30, maximum: 900 })),
          metadata: t.Optional(t.String()),
        }),
        detail: { tags: ["Verify"], summary: "Create QR verification session" },
      }
    )

    // Partner polls session status
    .get(
      "/:id",
      async (ctx) => {
        const { partner } = ctx as typeof ctx & AuthContext;
        requirePartner({ partner });

        return sessionService.getSession(ctx.params.id, partner!.partnerId);
      },
      {
        params: t.Object({ id: t.String() }),
        detail: { tags: ["Verify"], summary: "Poll verification session status" },
      }
    )

    // Browser polls a single session via its scoped session token
    .get(
      "/:id/public",
      async ({ params, headers }) => {
        const auth = headers.authorization;
        if (!auth) throw unauthorized("Missing authorization");
        const sessionToken = auth.replace("Bearer ", "");
        return sessionService.getPublicSession(params.id, sessionToken);
      },
      {
        params: t.Object({ id: t.String() }),
        detail: {
          tags: ["Verify"],
          summary: "Poll a verification session with a scoped session token",
        },
      }
    )

    // Castar app submits scan (user auth)
    .post(
      "/:id/scan",
      async (ctx) => {
        const { user } = ctx as typeof ctx & AuthContext;
        requireUser({ user });

        return sessionService.submitScan(ctx.params.id, user!.userId, {
          nonce: ctx.body.nonce,
          walletAddress: user!.address as `0x${string}`,
          chain: user!.chain,
        });
      },
      {
        params: t.Object({ id: t.String() }),
        body: t.Object({
          nonce: t.String(),
        }),
        detail: { tags: ["Verify"], summary: "Submit QR scan from Castar app" },
      }
    )

    // Castar app submits a short verification code (user auth)
    .post(
      "/code/scan",
      async (ctx) => {
        const { user } = ctx as typeof ctx & AuthContext;
        requireUser({ user });

        return sessionService.submitScanByCode(user!.userId, {
          code: ctx.body.code,
          walletAddress: user!.address as `0x${string}`,
          chain: user!.chain,
        });
      },
      {
        body: t.Object({
          code: t.String({ minLength: 6, maxLength: 6 }),
        }),
        detail: {
          tags: ["Verify"],
          summary: "Submit 6-digit verification code from Castar app",
        },
      }
    )

    // Partner cancels session
    .delete(
      "/:id",
      async (ctx) => {
        const { partner } = ctx as typeof ctx & AuthContext;
        requirePartner({ partner });

        await sessionService.cancelSession(ctx.params.id, partner!.partnerId);
        return { ok: true };
      },
      {
        params: t.Object({ id: t.String() }),
        detail: { tags: ["Verify"], summary: "Cancel verification session" },
      }
    )

    // Browser cancels a single session via its scoped session token
    .delete(
      "/:id/public",
      async ({ params, headers }) => {
        const auth = headers.authorization;
        if (!auth) throw unauthorized("Missing authorization");
        const sessionToken = auth.replace("Bearer ", "");
        await sessionService.cancelPublicSession(params.id, sessionToken);
        return { ok: true };
      },
      {
        params: t.Object({ id: t.String() }),
        detail: {
          tags: ["Verify"],
          summary: "Cancel a verification session with a scoped session token",
        },
      }
    );
}
