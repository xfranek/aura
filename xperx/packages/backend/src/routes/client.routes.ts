import { Elysia, t } from "elysia";
import type { PartnerAuthService } from "../services/auth/partner-auth.service";
import type { ClientAuthService } from "../services/auth/client-auth.service";
import type { ClientSyncService } from "../services/client/client-sync.service";
import {
  authPlugin,
  requireClient,
  type ClientPayload,
} from "../middleware/auth.middleware";
import { serializePerk, serializeProgressPerk } from "./perk-response";

type AuthContext = {
  client: ClientPayload | null;
};

export function clientRoutes(
  clientSyncService: ClientSyncService,
  partnerAuthService: PartnerAuthService,
  clientAuthService: ClientAuthService
) {
  return new Elysia({ prefix: "/client" })
    .use(authPlugin(partnerAuthService, clientAuthService))
    .post(
      "/users/sync",
      async (ctx) => {
        const { client } = ctx as typeof ctx & AuthContext;
        requireClient({ client });

        const result = await clientSyncService.syncUser(client.clientId, {
          externalUserId: ctx.body.externalUserId,
          walletAddress: ctx.body.walletAddress.toLowerCase() as `0x${string}`,
          chain: ctx.body.chain,
          metadata: ctx.body.metadata || null,
        });

        ctx.set.status = 201;
        return result;
      },
      {
        body: t.Object({
          externalUserId: t.String(),
          walletAddress: t.String(),
          chain: t.Number(),
          metadata: t.Optional(t.String()),
        }),
        detail: {
          tags: ["Clients"],
          summary: "Upsert a client-owned user and wallet mapping",
        },
      }
    )
    .post(
      "/holdings/sync",
      async (ctx) => {
        const { client } = ctx as typeof ctx & AuthContext;
        requireClient({ client });

        return clientSyncService.syncHoldings(client.clientId, {
          walletAddress: ctx.body.walletAddress.toLowerCase() as `0x${string}`,
          chain: ctx.body.chain,
          externalUserId: ctx.body.externalUserId,
          asOfBlock: ctx.body.asOfBlock || null,
          asOfTimestamp: ctx.body.asOfTimestamp || null,
          positions: ctx.body.positions.map((position) => ({
            tokenAddress: position.tokenAddress.toLowerCase() as `0x${string}`,
            tokenSymbol: position.tokenSymbol,
            walletBalance: position.walletBalance,
            vaultBalance: position.vaultBalance,
            effectiveBalance: position.effectiveBalance,
            vaultAddress: position.vaultAddress
              ? (position.vaultAddress.toLowerCase() as `0x${string}`)
              : null,
            balanceMethod: position.balanceMethod || "balanceOf",
          })),
        });
      },
      {
        body: t.Object({
          walletAddress: t.String(),
          chain: t.Number(),
          externalUserId: t.Optional(t.String()),
          asOfBlock: t.Optional(t.String()),
          asOfTimestamp: t.Optional(t.Number()),
          positions: t.Array(
            t.Object({
              tokenAddress: t.String(),
              tokenSymbol: t.String(),
              walletBalance: t.String(),
              vaultBalance: t.String(),
              effectiveBalance: t.String(),
              vaultAddress: t.Optional(t.String()),
              balanceMethod: t.Optional(
                t.Union([t.Literal("balanceOf"), t.Literal("sharesOf")])
              ),
            })
          ),
        }),
        detail: {
          tags: ["Clients"],
          summary: "Sync a wallet holdings snapshot for perk progress and claims",
        },
      }
    )
    .get(
      "/perks/catalog",
      async (ctx) => {
        const { client } = ctx as typeof ctx & AuthContext;
        requireClient({ client });

        const catalog = await clientSyncService.getCatalog(Number(ctx.query.chain));
        return { perks: catalog.map(serializePerk) };
      },
      {
        query: t.Object({
          chain: t.String(),
        }),
        detail: {
          tags: ["Clients"],
          summary: "List the active xPerx catalog for a client and chain",
        },
      }
    )
    .get(
      "/perks/progress",
      async (ctx) => {
        const { client } = ctx as typeof ctx & AuthContext;
        requireClient({ client });

        const progress = await clientSyncService.getProgress(
          ctx.query.walletAddress.toLowerCase() as `0x${string}`,
          Number(ctx.query.chain)
        );

        return { perks: progress.map(serializeProgressPerk) };
      },
      {
        query: t.Object({
          walletAddress: t.String(),
          chain: t.String(),
        }),
        detail: {
          tags: ["Clients"],
          summary: "Read client wallet perk progress with eligibility state",
        },
      }
    )
    .post(
      "/checkout/verify",
      async (ctx) => {
        const { client } = ctx as typeof ctx & AuthContext;
        requireClient({ client });

        const result = await clientSyncService.checkoutVerify(
          ctx.body.walletAddress.toLowerCase() as `0x${string}`,
          ctx.body.chain,
          ctx.body.tokenSymbol
        );

        return result;
      },
      {
        body: t.Object({
          walletAddress: t.String(),
          chain: t.Number(),
          tokenSymbol: t.String(),
        }),
        detail: {
          tags: ["Clients"],
          summary:
            "Verify CLO eligibility at checkout — checks active attestation and returns perk benefit",
        },
      }
    );
}
