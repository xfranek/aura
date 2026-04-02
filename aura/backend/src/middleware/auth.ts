import type { Next } from "hono";
import type { Context } from "hono";
import { verifyToken } from "../lib/auth";

export type AppEnv = { Variables: { userId: string } };

export async function authMiddleware(c: Context<AppEnv>, next: Next) {
  const header = c.req.header("Authorization");
  if (!header?.startsWith("Bearer ")) {
    return c.json({ error: "Missing token" }, 401);
  }

  const payload = await verifyToken(header.slice(7));
  if (!payload) {
    return c.json({ error: "Invalid token" }, 401);
  }

  c.set("userId", payload.sub);
  await next();
}
