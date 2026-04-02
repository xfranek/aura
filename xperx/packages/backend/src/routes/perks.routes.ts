import { Elysia, t } from "elysia";
import type { PerksService } from "../services/perks/perks.service";
import type { ClaimService } from "../services/perks/claim.service";
import type { PartnerAuthService } from "../services/auth/partner-auth.service";
import {
  authPlugin,
  requireUser,
  requireAuth,
  type UserPayload,
  type PartnerPayload,
} from "../middleware/auth.middleware";
import {
  serializeClaim,
  serializeEligiblePerk,
  serializePerk,
} from "./perk-response";

type AuthContext = {
  user: UserPayload | null;
  partner: PartnerPayload | null;
};

export function perksRoutes(
  perksService: PerksService,
  claimService: ClaimService,
  partnerAuthService: PartnerAuthService
) {
  return new Elysia({ prefix: "/perks" })
    .use(authPlugin(partnerAuthService))
    .get(
      "/",
      async (ctx) => {
        const { user, partner } = ctx as typeof ctx & AuthContext;
        requireAuth({ user, partner });
        const perksList = await perksService.listPerks({
          chain: ctx.query.chain ? Number(ctx.query.chain) : undefined,
          tokenSymbol: ctx.query.tokenSymbol || undefined,
        });
        return { perks: perksList.map(serializePerk) };
      },
      {
        query: t.Object({
          chain: t.Optional(t.String()),
          tokenSymbol: t.Optional(t.String()),
        }),
        detail: {
          tags: ["Perks"],
          summary: "List available perks",
        },
      }
    )
    .get(
      "/eligible",
      async (ctx) => {
        const { user } = ctx as typeof ctx & AuthContext;
        requireUser({ user });
        const eligible = await perksService.getEligiblePerks(
          ctx.query.walletAddress as `0x${string}`,
          Number(ctx.query.chain)
        );
        return { eligible: eligible.map(serializeEligiblePerk) };
      },
      {
        query: t.Object({
          walletAddress: t.String(),
          chain: t.String(),
        }),
        detail: {
          tags: ["Perks"],
          summary: "List user's eligible perks with live balance check",
        },
      }
    )
    .post(
      "/claim",
      async (ctx) => {
        const { user } = ctx as typeof ctx & AuthContext;
        requireUser({ user });
        const result = await claimService.claimPerk({
          userId: user!.userId,
          walletAddress: ctx.body.walletAddress as `0x${string}`,
          chain: ctx.body.chain,
          perkId: ctx.body.perkId,
        });
        return result;
      },
      {
        body: t.Object({
          perkId: t.String(),
          walletAddress: t.String(),
          chain: t.Number(),
        }),
        detail: {
          tags: ["Perks"],
          summary: "Claim a perk (creates EAS attestation)",
        },
      }
    )
    .get(
      "/claims",
      async (ctx) => {
        const { user } = ctx as typeof ctx & AuthContext;
        requireUser({ user });
        const claimsList = await perksService.listClaims(
          user!.userId,
          ctx.query.status || undefined
        );
        return { claims: claimsList.map(serializeClaim) };
      },
      {
        query: t.Object({
          status: t.Optional(t.String()),
        }),
        detail: {
          tags: ["Perks"],
          summary: "List user's claims",
        },
      }
    );
}
