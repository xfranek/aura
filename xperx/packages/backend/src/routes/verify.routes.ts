import { Elysia, t } from "elysia";
import type { VerificationService } from "../services/attestation/verify";
import type { PartnerAuthService } from "../services/auth/partner-auth.service";
import {
  authPlugin,
  requirePartner,
  type UserPayload,
  type PartnerPayload,
} from "../middleware/auth.middleware";

type AuthContext = {
  user: UserPayload | null;
  partner: PartnerPayload | null;
};

export function verifyRoutes(
  verificationService: VerificationService,
  partnerAuthService: PartnerAuthService
) {
  return new Elysia({ prefix: "/verify" })
    .use(authPlugin(partnerAuthService))
    .get(
      "/:attestationUID",
      async (ctx) => {
        const { partner } = ctx as typeof ctx & AuthContext;
        requirePartner({ partner });
        const result = await verificationService.verifyAttestation(
          ctx.params.attestationUID as `0x${string}`
        );
        return result;
      },
      {
        params: t.Object({
          attestationUID: t.String(),
        }),
        detail: {
          tags: ["Verify"],
          summary: "Verify attestation with live balance check",
        },
      }
    );
}
