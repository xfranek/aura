import { SignJWT } from "jose";
import { and, eq } from "drizzle-orm";
import type { db as DbType } from "../../db/client";
import { partners } from "../../db/schema";
import { env } from "../../config/env";
import { parseApiKey, verifySecret } from "../../utils/crypto";
import { unauthorized } from "../../utils/errors";

export class PartnerAuthService {
  private jwtSecret: Uint8Array;

  constructor(private db: typeof DbType) {
    this.jwtSecret = new TextEncoder().encode(env.JWT_SECRET);
  }

  async authenticate(
    apiKey: string
  ): Promise<{ token: string; partnerId: string }> {
    const parsed = parseApiKey(apiKey);
    if (!parsed) throw unauthorized("Invalid API key");

    const partner = await this.db.query.partners.findFirst({
      where: and(
        eq(partners.secretKeyId, parsed.keyId),
        eq(partners.isActive, true)
      ),
    });
    if (!partner) throw unauthorized("Invalid API key");

    const matches = await verifySecret(apiKey, partner.secretKeyHash);
    if (!matches) throw unauthorized("Invalid API key");

    const token = await new SignJWT({
      sub: partner.id,
      type: "partner",
    })
      .setProtectedHeader({ alg: "HS256" })
      .setIssuedAt()
      .setExpirationTime(env.JWT_EXPIRES_IN)
      .sign(this.jwtSecret);

    return { token, partnerId: partner.id };
  }

  async findPartnerById(partnerId: string) {
    return this.db.query.partners.findFirst({
      where: eq(partners.id, partnerId),
    });
  }

  async authenticatePublishableKey(
    publishableKey: string
  ): Promise<{ partnerId: string }> {
    const partner = await this.db.query.partners.findFirst({
      where: and(
        eq(partners.publishableKey, publishableKey),
        eq(partners.isActive, true)
      ),
    });
    if (!partner) throw unauthorized("Invalid publishable key");

    return { partnerId: partner.id };
  }
}
