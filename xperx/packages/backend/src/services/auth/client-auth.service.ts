import { SignJWT } from "jose";
import { and, eq } from "drizzle-orm";
import type { db as DbType } from "../../db/client";
import { clients } from "../../db/schema";
import { env } from "../../config/env";
import { parseApiKey, verifySecret } from "../../utils/crypto";
import { unauthorized } from "../../utils/errors";

export class ClientAuthService {
  private jwtSecret: Uint8Array;

  constructor(private db: typeof DbType) {
    this.jwtSecret = new TextEncoder().encode(env.JWT_SECRET);
  }

  async authenticate(
    apiKey: string
  ): Promise<{ token: string; clientId: string }> {
    const parsed = parseApiKey(apiKey);
    if (!parsed) throw unauthorized("Invalid API key");

    const client = await this.db.query.clients.findFirst({
      where: and(
        eq(clients.secretKeyId, parsed.keyId),
        eq(clients.isActive, true)
      ),
    });
    if (!client) throw unauthorized("Invalid API key");

    const matches = await verifySecret(apiKey, client.secretKeyHash);
    if (!matches) throw unauthorized("Invalid API key");

    const token = await new SignJWT({
      sub: client.id,
      type: "client",
    })
      .setProtectedHeader({ alg: "HS256" })
      .setIssuedAt()
      .setExpirationTime(env.JWT_EXPIRES_IN)
      .sign(this.jwtSecret);

    return { token, clientId: client.id };
  }

  async findClientById(clientId: string) {
    return this.db.query.clients.findFirst({
      where: eq(clients.id, clientId),
    });
  }
}
