import { Elysia, t } from "elysia";
import { eq, sql } from "drizzle-orm";
import type { db as DbType } from "../db/client";
import { partners, perks } from "../db/schema";
import type { PartnerAuthService } from "../services/auth/partner-auth.service";
import type { WebhookService } from "../services/webhook/webhook.service";
import type { EASService } from "../services/attestation/eas.service";
import {
  authPlugin,
  requirePartner,
  type UserPayload,
  type PartnerPayload,
} from "../middleware/auth.middleware";
import {
  generateApiKey,
  parseApiKey,
  hashSecret,
  generateWebhookSecret,
} from "../utils/crypto";
import { badRequest, conflict } from "../utils/errors";

type AuthContext = {
  user: UserPayload | null;
  partner: PartnerPayload | null;
};

export function partnerRoutes(
  db: typeof DbType,
  partnerAuthService: PartnerAuthService,
  webhookService: WebhookService,
  easService: EASService
) {
  return new Elysia({ prefix: "/partners" })
    .use(authPlugin(partnerAuthService))
    .post(
      "/register",
      async ({ body, set }) => {
        // Check email uniqueness
        const existing = await db.query.partners.findFirst({
          where: eq(partners.email, body.email),
        });
        if (existing) {
          throw conflict(
            "EMAIL_ALREADY_REGISTERED",
            "A partner with this email already exists"
          );
        }

        const publishableKey = generateApiKey("pk_live");
        const secretKey = generateApiKey("sk_live");
        const { keyId: secretKeyId } = parseApiKey(secretKey)!;
        const secretKeyHash = await hashSecret(secretKey);

        const [partner] = await db
          .insert(partners)
          .values({
            companyName: body.companyName,
            email: body.email,
            websiteUrl: body.websiteUrl || null,
            publishableKey,
            secretKeyId,
            secretKeyHash,
          })
          .returning();

        set.status = 201;
        return {
          partnerId: partner.id,
          publishableKey,
          secretKey,
        };
      },
      {
        body: t.Object({
          companyName: t.String(),
          email: t.String(),
          websiteUrl: t.Optional(t.String()),
        }),
        detail: {
          tags: ["Partners"],
          summary: "Partner self-registration",
        },
      }
    )
    .post(
      "/perks",
      async (ctx) => {
        const { partner } = ctx as typeof ctx & AuthContext;
        requirePartner({ partner });

        // Auto-assign onChainPerkId globally so on-chain resolver/verifier
        // config can safely key off (token, onChainPerkId).
        const maxPerkResult = await db
          .select({ maxId: sql<number>`COALESCE(MAX(${perks.onChainPerkId}), 0)` })
          .from(perks)

        const onChainPerkId = (maxPerkResult[0]?.maxId ?? 0) + 1;

        const [perk] = await db
          .insert(perks)
          .values({
            partnerId: partner!.partnerId,
            tokenAddress: ctx.body.tokenAddress.toLowerCase(),
            tokenSymbol: ctx.body.tokenSymbol,
            chain: ctx.body.chain,
            minBalance: BigInt(ctx.body.minBalance),
            minHoldDays: ctx.body.minHoldDays,
            onChainPerkId,
            name: ctx.body.name,
            description: ctx.body.description || null,
            benefitType: ctx.body.benefitType,
            benefitValue: ctx.body.benefitValue || null,
            activationMode: ctx.body.activationMode || "auto",
            eligibilitySource: ctx.body.eligibilitySource || "wallet",
            vaultAddress: ctx.body.vaultAddress?.toLowerCase() || null,
            balanceMethod: ctx.body.balanceMethod || "balanceOf",
          })
          .returning();

        try {
          try {
            await easService.addSupportedToken(
              perk.tokenAddress as `0x${string}`
            );
          } catch (error) {
            console.warn(
              `[partners] addSupportedToken skipped for ${perk.tokenAddress}:`,
              error
            );
          }

          await easService.configurePerkSource({
            token: perk.tokenAddress as `0x${string}`,
            perkId: perk.onChainPerkId,
            eligibilitySource:
              (perk.eligibilitySource as "wallet" | "wallet_plus_vault") ??
              "wallet",
            vaultAddress: perk.vaultAddress as `0x${string}` | null,
            balanceMethod:
              (perk.balanceMethod as "balanceOf" | "sharesOf") ?? "balanceOf",
          });
        } catch (error) {
          await db.delete(perks).where(eq(perks.id, perk.id));
          throw badRequest(
            "ONCHAIN_SOURCE_CONFIG_FAILED",
            error instanceof Error
              ? error.message
              : "Failed to configure on-chain perk source"
          );
        }

        ctx.set.status = 201;
        return {
          perkId: perk.id,
          onChainPerkId,
        };
      },
      {
        body: t.Object({
          tokenAddress: t.String(),
          tokenSymbol: t.String(),
          chain: t.Number(),
          minBalance: t.String(),
          minHoldDays: t.Number(),
          name: t.String(),
          description: t.Optional(t.String()),
          benefitType: t.String(),
          benefitValue: t.Optional(t.String()),
          activationMode: t.Optional(
            t.Union([t.Literal("auto"), t.Literal("verification_session")])
          ),
          eligibilitySource: t.Optional(
            t.Union([t.Literal("wallet"), t.Literal("wallet_plus_vault")])
          ),
          vaultAddress: t.Optional(t.String()),
          balanceMethod: t.Optional(
            t.Union([t.Literal("balanceOf"), t.Literal("sharesOf")])
          ),
        }),
        detail: {
          tags: ["Partners"],
          summary: "Partner creates a new perk",
        },
      }
    )
    .post(
      "/webhooks",
      async (ctx) => {
        const { partner } = ctx as typeof ctx & AuthContext;
        requirePartner({ partner });

        const webhookSecret = generateWebhookSecret();

        await db
          .update(partners)
          .set({
            webhookUrl: ctx.body.url,
            webhookSecret,
            updatedAt: new Date(),
          })
          .where(eq(partners.id, partner!.partnerId));

        return { webhookSecret };
      },
      {
        body: t.Object({
          url: t.String(),
        }),
        detail: {
          tags: ["Partners"],
          summary: "Register or update webhook endpoint",
        },
      }
    );
}
