import { SiweMessage } from "siwe";
import { SignJWT } from "jose";
import type { Redis } from "ioredis";
import { eq, and } from "drizzle-orm";
import type { db as DbType } from "../../db/client";
import { users, wallets } from "../../db/schema";
import { env } from "../../config/env";
import { generateNonce } from "../../utils/crypto";
import { unauthorized, badRequest } from "../../utils/errors";
import type { CacheStore } from "../cache/store";

const NONCE_TTL = 300; // 5 minutes

export class SiweService {
  private jwtSecret: Uint8Array;

  constructor(
    private redis: CacheStore,
    private db: typeof DbType
  ) {
    this.jwtSecret = new TextEncoder().encode(env.JWT_SECRET);
  }

  async createNonce(): Promise<string> {
    const nonce = generateNonce();
    await this.redis.setex(`siwe:nonce:${nonce}`, NONCE_TTL, "1");
    return nonce;
  }

  async verifyAndAuthenticate(
    message: string,
    signature: string
  ): Promise<{ token: string; userId: string }> {
    // Parse the SIWE message
    let siweMessage: SiweMessage;
    try {
      siweMessage = new SiweMessage(message);
    } catch {
      throw badRequest("INVALID_SIWE_MESSAGE", "Could not parse SIWE message");
    }

    // Verify the signature
    let fields;
    try {
      const result = await siweMessage.verify({ signature });
      if (!result.success) {
        throw unauthorized("Invalid SIWE signature");
      }
      fields = result.data;
    } catch (err) {
      if (err instanceof Error && err.name === "AppError") throw err;
      throw unauthorized("SIWE verification failed");
    }

    // Check nonce exists in Redis (one-time use)
    const nonceKey = `siwe:nonce:${fields.nonce}`;
    const nonceExists = await this.redis.get(nonceKey);
    if (!nonceExists) {
      throw unauthorized("Invalid or expired nonce");
    }
    await this.redis.del(nonceKey);

    const walletAddress = fields.address.toLowerCase();
    const chain = fields.chainId || env.CHAIN_ID;

    // Upsert user: find existing wallet or create new user + wallet
    const existingWallet = await this.db.query.wallets.findFirst({
      where: and(
        eq(wallets.chain, chain),
        eq(wallets.address, walletAddress)
      ),
    });

    let userId: string;

    if (existingWallet) {
      userId = existingWallet.userId;
    } else {
      // Create new user and wallet
      const [newUser] = await this.db
        .insert(users)
        .values({})
        .returning();

      await this.db.insert(wallets).values({
        userId: newUser.id,
        chain,
        address: walletAddress,
        siweProof: signature,
      });

      userId = newUser.id;
    }

    // Generate JWT
    const token = await new SignJWT({
      sub: userId,
      address: walletAddress,
      chain,
      type: "user",
    })
      .setProtectedHeader({ alg: "HS256" })
      .setIssuedAt()
      .setExpirationTime(env.JWT_EXPIRES_IN)
      .sign(this.jwtSecret);

    return { token, userId };
  }
}
