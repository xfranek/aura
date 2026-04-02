import { Hono } from "hono";
import { eq } from "drizzle-orm";
import { db } from "../db";
import { users } from "../db/schema";
import { decryptKey } from "../lib/wallet";
import { getUserPerksPayload } from "../services/xperxSync";
import { authMiddleware, type AppEnv } from "../middleware/auth";
import {
  XPERX_CHAIN_ID,
  authenticateXperxUser,
  parseXperxVerificationQr,
  submitXperxCodeScan,
  submitXperxQrScan,
} from "../lib/xperx";

export const perkRoutes = new Hono<AppEnv>();

perkRoutes.use("*", authMiddleware);

perkRoutes.get("/", async (c) => {
  const userId = c.get("userId") as string;

  try {
    const payload = await getUserPerksPayload(userId);
    return c.json(payload);
  } catch (error) {
    console.error(`[perks] failed to load perks for ${userId}:`, error);
    return c.json(
      {
        syncStatus: "degraded",
        stale: true,
        error: "Failed to load perks",
        perks: [],
      },
      502
    );
  }
});

perkRoutes.post("/scan-qr", async (c) => {
  const userId = c.get("userId") as string;
  const body = await c.req.json<{ qrContent?: string }>().catch(() => null);
  const qrContent = body?.qrContent?.trim();

  if (!qrContent) {
    return c.json(
      {
        accepted: false,
        status: "failed",
        message: "QR content is required",
      },
      400
    );
  }

  const parsedQr = parseXperxVerificationQr(qrContent);
  if (!parsedQr) {
    return c.json(
      {
        accepted: false,
        status: "failed",
        message: "This QR code is not a valid xPerx verification session",
      },
      400
    );
  }

  const [user] = await db
    .select({
      id: users.id,
      walletAddress: users.walletAddress,
      walletEncryptedKey: users.walletEncryptedKey,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  if (!user) {
    return c.json(
      {
        accepted: false,
        status: "failed",
        message: "User not found",
      },
      404
    );
  }

  try {
    const auth = await authenticatePerksUser(user);

    const scan = await submitXperxQrScan({
      userToken: auth.token,
      sessionId: parsedQr.sessionId,
      nonce: parsedQr.nonce,
    });

    await getUserPerksPayload(userId).catch((error) => {
      console.warn(`[perks] post-scan refresh failed for ${userId}:`, error);
    });

    return c.json({
      accepted: scan.status === "verified",
      sessionId: parsedQr.sessionId,
      status: scan.status,
      message: scan.error?.message ?? null,
      attestationUid: scan.claim?.attestationUID ?? null,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to process xPerx scan";

    console.error(`[perks] scan-qr failed for ${userId}:`, error);
    return c.json(
      {
        accepted: false,
        sessionId: parsedQr.sessionId,
        status: "failed",
        message,
      },
      502
    );
  }
});

perkRoutes.post("/scan-code", async (c) => {
  const userId = c.get("userId") as string;
  const body = await c.req.json<{ code?: string }>().catch(() => null);
  const code = body?.code?.trim();

  if (!code || !/^\d{6}$/.test(code)) {
    return c.json(
      {
        accepted: false,
        status: "failed",
        message: "A 6-digit code is required",
      },
      400
    );
  }

  const [user] = await db
    .select({
      id: users.id,
      walletAddress: users.walletAddress,
      walletEncryptedKey: users.walletEncryptedKey,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  if (!user) {
    return c.json(
      {
        accepted: false,
        status: "failed",
        message: "User not found",
      },
      404
    );
  }

  try {
    const auth = await authenticatePerksUser(user);
    const scan = await submitXperxCodeScan({
      userToken: auth.token,
      code,
    });

    await getUserPerksPayload(userId).catch((error) => {
      console.warn(`[perks] post-code refresh failed for ${userId}:`, error);
    });

    return c.json({
      accepted: scan.status === "verified",
      status: scan.status,
      message: scan.error?.message ?? null,
      attestationUid: scan.claim?.attestationUID ?? null,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to process xPerx code";

    console.error(`[perks] scan-code failed for ${userId}:`, error);
    return c.json(
      {
        accepted: false,
        status: "failed",
        message,
      },
      502
    );
  }
});

async function authenticatePerksUser(user: {
  walletEncryptedKey: string;
  walletAddress: string;
}) {
  const walletPrivateKey = decryptKey(
    user.walletEncryptedKey,
    process.env.JOSE_SECRET!
  ) as `0x${string}`;

  return authenticateXperxUser({
    walletPrivateKey,
    walletAddress: user.walletAddress,
    chain: XPERX_CHAIN_ID,
  });
}
