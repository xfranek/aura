import { eq, and, lt, inArray, gt } from "drizzle-orm";
import { SignJWT, jwtVerify } from "jose";
import type { db as DbType } from "../../db/client";
import type { ClaimService } from "../perks/claim.service";
import type { PerksService } from "../perks/perks.service";
import { verificationSessions, claims, perks } from "../../db/schema";
import { generateNonce } from "../../utils/crypto";
import { notFound, badRequest, conflict, unauthorized } from "../../utils/errors";
import type { CacheStore } from "../cache/store";

const CASTAR_BASE_URL = "https://app.castar.io";

export interface CreateSessionOptions {
  perkId?: string;
  ttlSeconds?: number;
  metadata?: string;
}

export interface SessionResponse {
  sessionId: string;
  status: string;
  qrUrl?: string;
  qrContent?: string;
  shortCode?: string;
  expiresAt: string;
  metadata?: string | null;
  verification?: {
    attestationUID: string;
    txHash: string;
    walletAddress: string;
    claimId: string;
    perkId: string;
    verifiedAt: string;
  };
  error?: { code: string; message: string };
}

export interface EmbedSessionResponse extends SessionResponse {
  sessionToken: string;
}

export interface ScanParams {
  nonce: string;
  walletAddress: `0x${string}`;
  chain: number;
}

export interface CodeScanParams {
  code: string;
  walletAddress: `0x${string}`;
  chain: number;
}

export interface ScanResult {
  status: "verified" | "failed";
  perk?: {
    id: string;
    name: string;
    benefitType: string;
    benefitValue: string | null;
  };
  claim?: {
    id: string;
    attestationUID: string;
    txHash: string;
  };
  error?: { code: string; message: string };
}

export class VerificationSessionService {
  private readonly sessionJwtSecret: Uint8Array;
  private static readonly CODE_ATTEMPT_LIMIT = 6;
  private static readonly CODE_ATTEMPT_WINDOW_SECONDS = 60;

  constructor(
    private db: typeof DbType,
    private redis: CacheStore,
    private claimService: ClaimService,
    private perksService: PerksService
  ) {
    this.sessionJwtSecret = new TextEncoder().encode(
      process.env.JWT_SECRET || "xperx-session-test-secret"
    );
  }

  async createSession(
    partnerId: string,
    options: CreateSessionOptions
  ): Promise<SessionResponse> {
    const ttl = Math.min(Math.max(options.ttlSeconds ?? 300, 30), 900);

    // Validate perkId belongs to this partner if provided
    if (options.perkId) {
      const perk = await this.db.query.perks.findFirst({
        where: and(
          eq(perks.id, options.perkId),
          eq(perks.partnerId, partnerId)
        ),
      });
      if (!perk) throw notFound("PERK_NOT_FOUND", "Perk not found or not owned by this partner");
    }

    const nonce = generateNonce();
    const shortCode = await this.generateUniqueShortCode();
    const expiresAt = new Date(Date.now() + ttl * 1000);

    const [session] = await this.db
      .insert(verificationSessions)
      .values({
        partnerId,
        perkId: options.perkId ?? null,
        nonce,
        shortCode,
        ttlSeconds: ttl,
        metadata: options.metadata ?? null,
        expiresAt,
      })
      .returning();

    // Store nonce in Redis with TTL for fast lookup + expiry
    await this.redis.setex(`session:nonce:${nonce}`, ttl, session.id);
    await this.redis.setex(`session:code:${shortCode}`, ttl, session.id);

    const qrUrl = `${CASTAR_BASE_URL}/verify/${session.id}?t=${nonce}`;

    return {
      sessionId: session.id,
      status: session.status,
      qrUrl,
      qrContent: qrUrl,
      shortCode,
      expiresAt: expiresAt.toISOString(),
      metadata: options.metadata ?? null,
    };
  }

  async createEmbedSession(
    partnerId: string,
    options: CreateSessionOptions
  ): Promise<EmbedSessionResponse> {
    const session = await this.createSession(partnerId, options);
    const ttl = Math.min(Math.max(options.ttlSeconds ?? 300, 30), 900);
    const sessionToken = await new SignJWT({
      type: "partner_session",
      partnerId,
      sessionId: session.sessionId,
    })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(session.sessionId)
      .setIssuedAt()
      .setExpirationTime(`${ttl}s`)
      .sign(this.sessionJwtSecret);

    return {
      ...session,
      sessionToken,
    };
  }

  async getSession(
    sessionId: string,
    partnerId: string
  ): Promise<SessionResponse> {
    const session = await this.db.query.verificationSessions.findFirst({
      where: eq(verificationSessions.id, sessionId),
    });

    if (!session) throw notFound("SESSION_NOT_FOUND", "Verification session not found");
    if (session.partnerId !== partnerId)
      throw notFound("SESSION_NOT_FOUND", "Verification session not found");

    // Lazy expiry
    if (
      session.expiresAt < new Date() &&
      !["verified", "failed", "expired"].includes(session.status)
    ) {
      await this.db
        .update(verificationSessions)
        .set({ status: "expired" })
        .where(eq(verificationSessions.id, sessionId));
      session.status = "expired";
      await this.cleanupSessionCode(session);
      await this.redis.del(`session:nonce:${session.nonce}`);
    }

    const response: SessionResponse = {
      sessionId: session.id,
      status: session.status,
      expiresAt: session.expiresAt.toISOString(),
      metadata: session.metadata,
    };

    if (session.status === "verified" && session.attestationUid) {
      response.verification = {
        attestationUID: session.attestationUid,
        txHash: session.txHash!,
        walletAddress: session.walletAddress!,
        claimId: session.claimId!,
        perkId: session.perkId!,
        verifiedAt: session.verifiedAt!.toISOString(),
      };
    }

    if (session.status === "failed" && session.errorCode) {
      response.error = {
        code: session.errorCode,
        message: session.errorMessage ?? "Verification failed",
      };
    }

    return response;
  }

  async getPublicSession(
    sessionId: string,
    sessionToken: string
  ): Promise<SessionResponse> {
    await this.verifySessionToken(sessionId, sessionToken);
    return this.getSessionById(sessionId);
  }

  async submitScan(
    sessionId: string,
    userId: string,
    params: ScanParams
  ): Promise<ScanResult> {
    // Atomically consume nonce from Redis
    const storedSessionId = await this.redis.get(
      `session:nonce:${params.nonce}`
    );
    if (!storedSessionId || storedSessionId !== sessionId) {
      throw badRequest("INVALID_NONCE", "Invalid or expired scan nonce");
    }
    await this.redis.del(`session:nonce:${params.nonce}`);

    // Fetch session
    const session = await this.db.query.verificationSessions.findFirst({
      where: eq(verificationSessions.id, sessionId),
    });

    if (!session)
      throw notFound("SESSION_NOT_FOUND", "Verification session not found");
    if (session.shortCode) {
      await this.redis.del(`session:code:${session.shortCode}`);
    }
    if (session.expiresAt < new Date())
      throw badRequest("SESSION_EXPIRED", "Verification session expired");
    if (session.status !== "pending")
      throw conflict("SESSION_ALREADY_SCANNED", "Session already processed");

    // Transition: pending → scanned
    await this.db
      .update(verificationSessions)
      .set({
        status: "scanned",
        userId,
        walletAddress: params.walletAddress.toLowerCase(),
        chain: params.chain,
        scannedAt: new Date(),
      })
      .where(eq(verificationSessions.id, sessionId));

    // Transition: scanned → verifying
    await this.db
      .update(verificationSessions)
      .set({ status: "verifying" })
      .where(eq(verificationSessions.id, sessionId));

    // Determine which perk to use
    let perkId = session.perkId;

    if (!perkId) {
      // No specific perk — find first eligible from this partner
      const eligible = await this.perksService.getEligiblePerks(
        params.walletAddress,
        params.chain
      );
      const partnerPerk = eligible.find(
        (e) => e.eligible && e.perk.partnerId === session.partnerId
      );
      if (!partnerPerk) {
        await this.db
          .update(verificationSessions)
          .set({
            status: "failed",
            errorCode: "NO_ELIGIBLE_PERK",
            errorMessage: "No eligible perks found for this wallet",
          })
          .where(eq(verificationSessions.id, sessionId));

        return {
          status: "failed",
          error: {
            code: "NO_ELIGIBLE_PERK",
            message: "No eligible perks found for this wallet",
          },
        };
      }
      perkId = partnerPerk.perk.id;
    }

    // Try to claim (or reuse existing claim)
    try {
      const result = await this.claimService.claimPerk({
        userId,
        walletAddress: params.walletAddress,
        chain: params.chain,
        perkId,
        verificationSession: {
          sessionId: session.id,
          metadata: session.metadata,
        },
      });

      // Get perk details for response
      const perk = await this.db.query.perks.findFirst({
        where: eq(perks.id, perkId),
      });

      // Transition: verifying → verified
      await this.db
        .update(verificationSessions)
        .set({
          status: "verified",
          perkId,
          claimId: result.claimId,
          attestationUid: result.attestationUID,
          txHash: result.txHash,
          verifiedAt: new Date(),
        })
        .where(eq(verificationSessions.id, sessionId));

      return {
        status: "verified",
        perk: perk
          ? {
              id: perk.id,
              name: perk.name,
              benefitType: perk.benefitType,
              benefitValue: perk.benefitValue,
            }
          : undefined,
        claim: {
          id: result.claimId,
          attestationUID: result.attestationUID,
          txHash: result.txHash,
        },
      };
    } catch (err: any) {
      // Handle duplicate active claim — reuse existing
      if (err.code === "DUPLICATE_ACTIVE_CLAIM") {
        const existingClaim = await this.db.query.claims.findFirst({
          where: and(
            eq(claims.userId, userId),
            eq(claims.perkId, perkId!),
            eq(claims.status, "ACTIVE")
          ),
          with: { perk: true },
        });

        if (existingClaim) {
          await this.db
            .update(verificationSessions)
            .set({
              status: "verified",
              perkId,
              claimId: existingClaim.id,
              attestationUid: existingClaim.attestationUid,
              txHash: existingClaim.txHash,
              verifiedAt: new Date(),
            })
            .where(eq(verificationSessions.id, sessionId));

          return {
            status: "verified",
            perk: {
              id: existingClaim.perk.id,
              name: existingClaim.perk.name,
              benefitType: existingClaim.perk.benefitType,
              benefitValue: existingClaim.perk.benefitValue,
            },
            claim: {
              id: existingClaim.id,
              attestationUID: existingClaim.attestationUid,
              txHash: existingClaim.txHash,
            },
          };
        }
      }

      // Other failures
      const errorCode = err.code ?? "VERIFICATION_FAILED";
      const errorMessage = err.message ?? "Verification failed";

      await this.db
        .update(verificationSessions)
        .set({ status: "failed", errorCode, errorMessage })
        .where(eq(verificationSessions.id, sessionId));

      return {
        status: "failed",
        error: { code: errorCode, message: errorMessage },
      };
    }
  }

  async submitScanByCode(
    userId: string,
    params: CodeScanParams
  ): Promise<ScanResult> {
    const code = params.code.trim();
    if (!/^\d{6}$/.test(code)) {
      throw badRequest("INVALID_SHORT_CODE", "Code must be a 6-digit number");
    }

    await this.guardCodeAttempts(code, userId);

    const sessionId =
      (await this.redis.get(`session:code:${code}`)) ??
      (await this.findPendingSessionIdByCode(code));

    if (!sessionId) {
      throw badRequest("INVALID_SHORT_CODE", "Invalid or expired session code");
    }

    const session = await this.db.query.verificationSessions.findFirst({
      where: eq(verificationSessions.id, sessionId),
    });

    if (!session || session.shortCode !== code) {
      throw badRequest("INVALID_SHORT_CODE", "Invalid or expired session code");
    }
    if (session.expiresAt < new Date()) {
      await this.cleanupSessionCode(session);
      throw badRequest("SESSION_EXPIRED", "Verification session expired");
    }
    if (session.status !== "pending") {
      throw conflict("SESSION_ALREADY_SCANNED", "Session already processed");
    }

    await this.clearCodeAttempts(code, userId);

    return this.submitScan(session.id, userId, {
      nonce: session.nonce,
      walletAddress: params.walletAddress,
      chain: params.chain,
    });
  }

  async cancelSession(sessionId: string, partnerId: string): Promise<void> {
    const session = await this.db.query.verificationSessions.findFirst({
      where: eq(verificationSessions.id, sessionId),
    });

    if (!session) throw notFound("SESSION_NOT_FOUND", "Session not found");
    if (session.partnerId !== partnerId)
      throw notFound("SESSION_NOT_FOUND", "Session not found");

    if (["verified", "failed", "expired"].includes(session.status)) return;

    await this.db
      .update(verificationSessions)
      .set({ status: "expired" })
      .where(eq(verificationSessions.id, sessionId));

    await this.cleanupSessionCode(session);
    await this.redis.del(`session:nonce:${session.nonce}`);
  }

  async cancelPublicSession(
    sessionId: string,
    sessionToken: string
  ): Promise<void> {
    await this.verifySessionToken(sessionId, sessionToken);
    const session = await this.db.query.verificationSessions.findFirst({
      where: eq(verificationSessions.id, sessionId),
    });

    if (!session) throw notFound("SESSION_NOT_FOUND", "Session not found");
    await this.cancelSession(sessionId, session.partnerId);
  }

  async expireStale(): Promise<number> {
    const staleSessions = await this.db.query.verificationSessions.findMany({
      where: and(
        lt(verificationSessions.expiresAt, new Date()),
        inArray(verificationSessions.status, ["pending", "scanned"])
      ),
    });

    const result = await this.db
      .update(verificationSessions)
      .set({ status: "expired" })
      .where(
        and(
          lt(verificationSessions.expiresAt, new Date()),
          inArray(verificationSessions.status, ["pending", "scanned"])
        )
      )
      .returning({ id: verificationSessions.id });

    for (const session of staleSessions) {
      await this.cleanupSessionCode(session);
      await this.redis.del(`session:nonce:${session.nonce}`);
    }

    return result.length;
  }

  private async getSessionById(sessionId: string): Promise<SessionResponse> {
    const session = await this.db.query.verificationSessions.findFirst({
      where: eq(verificationSessions.id, sessionId),
    });

    if (!session) throw notFound("SESSION_NOT_FOUND", "Verification session not found");

    if (
      session.expiresAt < new Date() &&
      !["verified", "failed", "expired"].includes(session.status)
    ) {
      await this.db
        .update(verificationSessions)
        .set({ status: "expired" })
        .where(eq(verificationSessions.id, sessionId));
      session.status = "expired";
      await this.cleanupSessionCode(session);
      await this.redis.del(`session:nonce:${session.nonce}`);
    }

    const response: SessionResponse = {
      sessionId: session.id,
      status: session.status,
      shortCode: session.shortCode ?? undefined,
      expiresAt: session.expiresAt.toISOString(),
      metadata: session.metadata,
    };

    if (session.status === "verified" && session.attestationUid) {
      response.verification = {
        attestationUID: session.attestationUid,
        txHash: session.txHash!,
        walletAddress: session.walletAddress!,
        claimId: session.claimId!,
        perkId: session.perkId!,
        verifiedAt: session.verifiedAt!.toISOString(),
      };
    }

    if (session.status === "failed" && session.errorCode) {
      response.error = {
        code: session.errorCode,
        message: session.errorMessage ?? "Verification failed",
      };
    }

    return response;
  }

  private async verifySessionToken(
    sessionId: string,
    sessionToken: string
  ): Promise<void> {
    try {
      const { payload } = await jwtVerify(sessionToken, this.sessionJwtSecret);
      if (payload.type !== "partner_session") {
        throw unauthorized("Invalid session token");
      }
      if (payload.sub !== sessionId || payload.sessionId !== sessionId) {
        throw unauthorized("Session token does not match the requested session");
      }
    } catch (error) {
      if ((error as Error).name === "AppError") {
        throw error;
      }
      throw unauthorized("Invalid session token");
    }
  }

  private async generateUniqueShortCode(): Promise<string> {
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const candidate = Math.floor(Math.random() * 1_000_000)
        .toString()
        .padStart(6, "0");

      const existing = await this.db.query.verificationSessions.findFirst({
        where: and(
          eq(verificationSessions.shortCode, candidate),
          gt(verificationSessions.expiresAt, new Date()),
          inArray(verificationSessions.status, ["pending", "scanned", "verifying"])
        ),
      });

      if (!existing) return candidate;
    }

    throw conflict("SHORT_CODE_EXHAUSTED", "Failed to allocate a unique session code");
  }

  private async findPendingSessionIdByCode(code: string): Promise<string | null> {
    const session = await this.db.query.verificationSessions.findFirst({
      where: and(
        eq(verificationSessions.shortCode, code),
        gt(verificationSessions.expiresAt, new Date()),
        inArray(verificationSessions.status, ["pending", "scanned", "verifying"])
      ),
    });

    if (session) {
      const ttl = Math.max(
        1,
        Math.ceil((session.expiresAt.getTime() - Date.now()) / 1000)
      );
      await this.redis.setex(`session:code:${code}`, ttl, session.id);
      return session.id;
    }

    return null;
  }

  private async guardCodeAttempts(code: string, userId: string): Promise<void> {
    const key = `session:code:attempts:${userId}:${code}`;
    const current = Number((await this.redis.get(key)) ?? "0");
    if (current >= VerificationSessionService.CODE_ATTEMPT_LIMIT) {
      throw badRequest(
        "SHORT_CODE_RATE_LIMITED",
        "Too many attempts for this session code. Please wait and try again."
      );
    }

    if (typeof (this.redis as any).incr === "function") {
      const next = await (this.redis as any).incr(key);
      if (next === 1) {
        await this.redis.setex(
          key,
          VerificationSessionService.CODE_ATTEMPT_WINDOW_SECONDS,
          String(next)
        );
      }
      return;
    }

    await this.redis.setex(
      key,
      VerificationSessionService.CODE_ATTEMPT_WINDOW_SECONDS,
      String(current + 1)
    );
  }

  private async clearCodeAttempts(code: string, userId: string): Promise<void> {
    await this.redis.del(`session:code:attempts:${userId}:${code}`);
  }

  private async cleanupSessionCode(session: { shortCode?: string | null }) {
    if (!session.shortCode) return;
    await this.redis.del(`session:code:${session.shortCode}`);
  }
}
