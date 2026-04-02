import { Elysia } from "elysia";
import { jwtVerify } from "jose";
import { env } from "../config/env";
import { unauthorized } from "../utils/errors";
import type { PartnerAuthService } from "../services/auth/partner-auth.service";
import type { ClientAuthService } from "../services/auth/client-auth.service";

export interface UserPayload {
  userId: string;
  address: string;
  chain: number;
}

export interface PartnerPayload {
  partnerId: string;
}

export interface ClientPayload {
  clientId: string;
}

const jwtSecret = new TextEncoder().encode(env.JWT_SECRET);

async function verifyToken(
  token: string
): Promise<{
  user?: UserPayload;
  partner?: PartnerPayload;
  client?: ClientPayload;
}> {
  const { payload } = await jwtVerify(token, jwtSecret);

  if (payload.type === "user") {
    return {
      user: {
        userId: payload.sub as string,
        address: payload.address as string,
        chain: payload.chain as number,
      },
    };
  }

  if (payload.type === "partner") {
    return {
      partner: {
        partnerId: payload.sub as string,
      },
    };
  }

  if (payload.type === "client") {
    return {
      client: {
        clientId: payload.sub as string,
      },
    };
  }

  if (payload.type === "partner_session") {
    return {};
  }

  throw unauthorized("Invalid token type");
}

export function authPlugin(
  partnerAuthService: PartnerAuthService,
  clientAuthService?: ClientAuthService
) {
  return new Elysia({ name: "auth" }).derive(
    { as: "scoped" },
    async ({
      headers,
    }): Promise<{
      user: UserPayload | null;
      partner: PartnerPayload | null;
      client: ClientPayload | null;
    }> => {
      const authHeader = headers.authorization;
      if (!authHeader) {
        return { user: null, partner: null, client: null };
      }

      const token = authHeader.replace("Bearer ", "");

      // Check if it's a raw partner secret key
      if (token.startsWith("sk_live_") || token.startsWith("sk_test_")) {
        try {
          const result = await partnerAuthService.authenticate(token);
          return {
            user: null,
            partner: { partnerId: result.partnerId },
            client: null,
          };
        } catch {
          return { user: null, partner: null, client: null };
        }
      }

      if ((token.startsWith("ck_live_") || token.startsWith("ck_test_")) && clientAuthService) {
        try {
          const result = await clientAuthService.authenticate(token);
          return {
            user: null,
            partner: null,
            client: { clientId: result.clientId },
          };
        } catch {
          return { user: null, partner: null, client: null };
        }
      }

      // publishable keys are handled by specific routes, not by authPlugin
      if (token.startsWith("pk_live_") || token.startsWith("pk_test_")) {
        return { user: null, partner: null, client: null };
      }

      // Otherwise, verify JWT
      try {
        const result = await verifyToken(token);
        return {
          user: result.user || null,
          partner: result.partner || null,
          client: result.client || null,
        };
      } catch (err) {
        console.error("[AUTH] JWT verification failed:", err);
        return { user: null, partner: null, client: null };
      }
    }
  );
}

export function requireUser(context: {
  user: UserPayload | null;
}): asserts context is { user: UserPayload } {
  if (!context.user) {
    throw unauthorized("User authentication required");
  }
}

export function requirePartner(context: {
  partner: PartnerPayload | null;
}): asserts context is { partner: PartnerPayload } {
  if (!context.partner) {
    throw unauthorized("Partner authentication required");
  }
}

export function requireClient(context: {
  client: ClientPayload | null;
}): asserts context is { client: ClientPayload } {
  if (!context.client) {
    throw unauthorized("Client authentication required");
  }
}

export function requireAuth(context: {
  user: UserPayload | null;
  partner: PartnerPayload | null;
  client?: ClientPayload | null;
}): void {
  if (!context.user && !context.partner && !context.client) {
    throw unauthorized("Authentication required");
  }
}
