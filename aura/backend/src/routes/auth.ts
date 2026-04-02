import { Hono } from "hono";
import { eq } from "drizzle-orm";
import { db } from "../db";
import { users } from "../db/schema";
import { hashPassword, verifyPassword, createToken } from "../lib/auth";
import { generateWallet, encryptKey } from "../lib/wallet";
import { generateSolanaKeypair } from "../lib/solana";
import { enqueueInitialXperxSync } from "../services/xperxSync";

export const authRoutes = new Hono();

authRoutes.post("/register", async (c) => {
  const { email, password } = await c.req.json<{
    email: string;
    password: string;
  }>();

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return c.json({ error: "Invalid email format" }, 400);
  }

  // Check existing
  const existing = await db
    .select()
    .from(users)
    .where(eq(users.email, email))
    .limit(1);
  if (existing.length > 0) {
    return c.json({ error: "Email already registered" }, 409);
  }

  // Generate Euler wallet + Solana wallet
  const { privateKey, address } = generateWallet();
  const encryptedKey = encryptKey(privateKey, process.env.JOSE_SECRET!);
  const solanaKp = generateSolanaKeypair();

  // Create user
  const [user] = await db
    .insert(users)
    .values({
      email,
      passwordHash: hashPassword(password),
      walletAddress: address,
      walletEncryptedKey: encryptedKey,
      solanaAddress: solanaKp.publicKey,
      solanaSecretKey: solanaKp.secretKey,
    })
    .returning({
      id: users.id,
      email: users.email,
      walletAddress: users.walletAddress,
    });

  const token = await createToken(user.id);

  console.log(`[auth] registered user ${user.id} wallet=${address}`);

  try {
    await enqueueInitialXperxSync(user.id);
  } catch (error) {
    console.error(`[auth] failed to enqueue xPerx sync for ${user.id}:`, error);
  }

  return c.json({ token, user });
});

authRoutes.post("/login", async (c) => {
  const { email, password } = await c.req.json<{
    email: string;
    password: string;
  }>();

  const [user] = await db
    .select()
    .from(users)
    .where(eq(users.email, email))
    .limit(1);

  if (!user || !verifyPassword(password, user.passwordHash)) {
    return c.json({ error: "Invalid credentials" }, 401);
  }

  const token = await createToken(user.id);

  return c.json({
    token,
    user: { id: user.id, email: user.email, walletAddress: user.walletAddress },
  });
});
