import { Elysia, t } from "elysia";
import type { SiweService } from "../services/auth/siwe.service";
import type { PartnerAuthService } from "../services/auth/partner-auth.service";

export function authRoutes(
  siweService: SiweService,
  partnerAuthService: PartnerAuthService
) {
  return new Elysia({ prefix: "/auth" })
    .get("/nonce", async () => {
      const nonce = await siweService.createNonce();
      return { nonce };
    })
    .post(
      "/siwe",
      async ({ body }) => {
        const result = await siweService.verifyAndAuthenticate(
          body.message,
          body.signature
        );
        return result;
      },
      {
        body: t.Object({
          message: t.String(),
          signature: t.String(),
        }),
        detail: {
          tags: ["Auth"],
          summary: "Sign-In with Ethereum",
        },
      }
    )
    .post(
      "/partner",
      async ({ body }) => {
        const result = await partnerAuthService.authenticate(body.apiKey);
        return result;
      },
      {
        body: t.Object({
          apiKey: t.String(),
        }),
        detail: {
          tags: ["Auth"],
          summary: "Partner API key authentication",
        },
      }
    );
}
