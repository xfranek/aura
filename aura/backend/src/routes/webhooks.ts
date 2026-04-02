import { Hono } from "hono";
import { eq } from "drizzle-orm";
import { db } from "../db";
import { users } from "../db/schema";
import { verifyWebhookSignature } from "../lib/bridge";
import { processPayment } from "../services/payment";

export const webhookRoutes = new Hono();

webhookRoutes.post("/bridge", async (c) => {
  const body = await c.req.text();
  const signature = c.req.header("X-Webhook-Signature") ?? "";

  // Verify signature (passthrough in sandbox)
  if (!verifyWebhookSignature(body, signature)) {
    return c.json({ error: "Invalid signature" }, 401);
  }

  const event = JSON.parse(body);
  console.log(`[webhook] received: ${event.event_type}`, JSON.stringify(event, null, 2));

  // Handle card transaction events
  if (
    event.event_type === "card_transaction.created" &&
    event.event_object?.status === "approved"
  ) {
    const obj = event.event_object;

    // Find user by Bridge card account ID
    const [user] = await db
      .select()
      .from(users)
      .where(eq(users.bridgeCardAccountId, obj.card_account_id))
      .limit(1);

    if (!user) {
      console.error(`[webhook] no user for card_account_id=${obj.card_account_id}`);
      return c.json({ received: true });
    }

    const amount = Math.abs(Number(obj.amount));
    const merchant = obj.merchant_name ?? "Unknown";

    try {
      await processPayment({
        userId: user.id,
        merchant,
        amountUsd: amount,
        bridgeTransactionId: obj.id,
      });
    } catch (err) {
      console.error(`[webhook] payment processing failed:`, err);
    }
  }

  return c.json({ received: true });
});
