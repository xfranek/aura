import { Hono } from "hono";
import { eq } from "drizzle-orm";
import { db } from "../db";
import { users } from "../db/schema";
import * as bridge from "../lib/bridge";
import { authMiddleware, type AppEnv } from "../middleware/auth";

export const cardRoutes = new Hono<AppEnv>();

cardRoutes.use("*", authMiddleware);

// Step 1: Create Bridge customer (fast, no polling)
cardRoutes.post("/create", async (c) => {
  const userId = c.get("userId") as string;

  const [user] = await db
    .select()
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!user) return c.json({ error: "User not found" }, 404);

  if (user.bridgeCardAccountId) {
    return c.json({ status: "provisioned", cardId: user.bridgeCardAccountId });
  }

  let customerId = user.bridgeCustomerId;
  if (!customerId) {
    try {
      const customer = await bridge.createCustomer({
        firstName: "Demo",
        lastName: "User",
        email: user.email,
        birthDate: "1990-01-15",
        ssn: "123-45-6789",
        address: {
          street: "123 Main St",
          city: "San Francisco",
          state: "CA",
          postalCode: "94105",
        },
      });
      customerId = customer.id;
      await db
        .update(users)
        .set({ bridgeCustomerId: customerId })
        .where(eq(users.id, userId));
    } catch (err: any) {
      console.error(`[card] create customer failed for user=${userId}:`, err.message);
      return c.json({ error: "Failed to create card customer", details: err.message }, 400);
    }
  }

  return c.json({ status: "pending_approval", customerId });
});

// Step 2: UI polls this to check KYC approval status
cardRoutes.get("/status", async (c) => {
  const userId = c.get("userId") as string;

  const [user] = await db
    .select()
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!user) return c.json({ error: "User not found" }, 404);

  if (user.bridgeCardAccountId) {
    return c.json({ status: "provisioned", cardId: user.bridgeCardAccountId });
  }

  if (!user.bridgeCustomerId) {
    return c.json({ status: "no_customer" });
  }

  const customer = await bridge.getCustomer(user.bridgeCustomerId);
  const base = customer.endorsements?.find((e: any) => e.name === "base");

  if (base?.status === "approved") {
    return c.json({ status: "approved", customerId: user.bridgeCustomerId });
  }

  return c.json({ status: "pending_approval", endorsementStatus: base?.status ?? "unknown" });
});

// Step 3: UI calls this once status is "approved"
cardRoutes.post("/provision", async (c) => {
  const userId = c.get("userId") as string;

  const [user] = await db
    .select()
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!user) return c.json({ error: "User not found" }, 404);

  if (user.bridgeCardAccountId) {
    const card = await bridge.getCardAccount(user.bridgeCustomerId!, user.bridgeCardAccountId);
    return c.json({ cardId: card.id, last4: card.card_details.last_4, expiry: card.card_details.expiry });
  }

  if (!user.bridgeCustomerId) {
    return c.json({ error: "Create customer first" }, 400);
  }
  if (!user.solanaAddress) {
    return c.json({ error: "No Solana wallet" }, 400);
  }

  const card = await bridge.provisionCard(user.bridgeCustomerId, user.solanaAddress);

  await db
    .update(users)
    .set({ bridgeCardAccountId: card.id })
    .where(eq(users.id, userId));

  console.log(`[card] created for user=${userId} card=${card.id}`);

  return c.json({
    cardId: card.id,
    last4: card.card_details.last_4,
    expiry: card.card_details.expiry,
  });
});

cardRoutes.get("/details", async (c) => {
  const userId = c.get("userId") as string;

  const [user] = await db
    .select()
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!user?.bridgeCustomerId || !user?.bridgeCardAccountId) {
    return c.json({ error: "No card found" }, 404);
  }

  const card = await bridge.getCardAccount(
    user.bridgeCustomerId,
    user.bridgeCardAccountId,
  );

  return c.json({
    last4: card.card_details.last_4,
    expiry: card.card_details.expiry,
    network: "visa",
    frozen: card.status === "frozen",
    balance: Number(card.balances.available.amount),
  });
});

// --- Ephemeral key for PCI-compliant card reveal ---
cardRoutes.post("/ephemeral-key", async (c) => {
  const userId = c.get("userId") as string;
  const { client_nonce } = await c.req.json<{ client_nonce: string }>();

  if (!client_nonce) {
    return c.json({ error: "client_nonce is required" }, 400);
  }

  const [user] = await db
    .select()
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!user?.bridgeCustomerId || !user?.bridgeCardAccountId) {
    return c.json({ error: "No card found" }, 404);
  }

  const { ephemeral_key } = await bridge.getEphemeralKey(
    user.bridgeCustomerId,
    user.bridgeCardAccountId,
    client_nonce,
  );

  return c.json({ ephemeral_key });
});

cardRoutes.post("/freeze", async (c) => {
  const userId = c.get("userId") as string;
  const { freeze } = await c.req.json<{ freeze: boolean }>();

  const [user] = await db
    .select()
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!user?.bridgeCustomerId || !user?.bridgeCardAccountId) {
    return c.json({ error: "No card found" }, 404);
  }

  if (freeze) {
    await bridge.freezeCard(user.bridgeCustomerId, user.bridgeCardAccountId);
  } else {
    await bridge.unfreezeCard(user.bridgeCustomerId, user.bridgeCardAccountId);
  }

  return c.json({ frozen: freeze });
});
