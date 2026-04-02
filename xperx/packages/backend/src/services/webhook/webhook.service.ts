import { eq, and, lte } from "drizzle-orm";
import { createId } from "@paralleldrive/cuid2";
import {
  PERK_WEBHOOK_API_VERSION,
  signWebhookPayload,
  type PerkWebhookData,
  type PerkWebhookEnvelope,
  type PerkWebhookEventType,
} from "@xperx/partner-sdk";
import type { db as DbType } from "../../db/client";
import { partners, webhookLogs } from "../../db/schema";
import { getNextRetryAt } from "./retry";

export class WebhookService {
  constructor(private db: typeof DbType) {}

  async dispatch(
    partnerId: string,
    eventPayload: { type: PerkWebhookEventType; data: PerkWebhookData }
  ) {
    const partner = await this.db.query.partners.findFirst({
      where: eq(partners.id, partnerId),
    });

    if (!partner?.webhookUrl || !partner.webhookSecret) {
      return; // No webhook configured, skip silently
    }

    const fullEvent: PerkWebhookEnvelope = {
      id: `evt_${createId()}`,
      type: eventPayload.type,
      apiVersion: PERK_WEBHOOK_API_VERSION,
      createdAt: new Date().toISOString(),
      data: eventPayload.data,
    };

    const payload = JSON.stringify(fullEvent);

    const [log] = await this.db
      .insert(webhookLogs)
      .values({
        partnerId,
        event: eventPayload.type,
        payload,
        status: "pending",
      })
      .returning();

    // Fire and forget — don't block the caller
    this.attemptDelivery(log.id, fullEvent, partner.webhookUrl, partner.webhookSecret, payload)
      .catch((err) => console.error(`[WEBHOOK] Delivery failed: ${err}`));
  }

  async attemptDelivery(
    webhookLogId: string,
    event: PerkWebhookEnvelope,
    webhookUrl: string,
    webhookSecret: string,
    payload: string
  ) {
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = await signWebhookPayload(payload, webhookSecret, timestamp);

    try {
      const response = await fetch(webhookUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-XPerx-Webhook-Id": event.id,
          "X-XPerx-Webhook-Version": event.apiVersion,
          "X-XPerx-Signature": signature,
          "X-XPerx-Timestamp": timestamp.toString(),
        },
        body: payload,
      });

      if (response.ok) {
        await this.db
          .update(webhookLogs)
          .set({
            status: "delivered",
            httpStatus: response.status,
            attempts: 1,
            lastAttemptAt: new Date(),
          })
          .where(eq(webhookLogs.id, webhookLogId));
      } else {
        const body = await response.text().catch(() => "");
        await this.scheduleRetry(webhookLogId, response.status, body, 1);
      }
    } catch (err) {
      await this.scheduleRetry(webhookLogId, 0, String(err), 1);
    }
  }

  private async scheduleRetry(
    webhookLogId: string,
    httpStatus: number,
    responseBody: string,
    currentAttempt: number
  ) {
    const nextRetry = getNextRetryAt(currentAttempt);

    await this.db
      .update(webhookLogs)
      .set({
        status: nextRetry ? "retrying" : "failed",
        httpStatus,
        responseBody,
        attempts: currentAttempt,
        lastAttemptAt: new Date(),
        nextRetryAt: nextRetry,
      })
      .where(eq(webhookLogs.id, webhookLogId));
  }

  async processRetries() {
    const pendingRetries = await this.db.query.webhookLogs.findMany({
      where: and(
        eq(webhookLogs.status, "retrying"),
        lte(webhookLogs.nextRetryAt, new Date())
      ),
    });

    for (const log of pendingRetries) {
      const partner = await this.db.query.partners.findFirst({
        where: eq(partners.id, log.partnerId),
      });

      if (!partner?.webhookUrl || !partner.webhookSecret) continue;

      const payload = JSON.parse(log.payload) as PerkWebhookEnvelope;
      const timestamp = Math.floor(Date.now() / 1000);
      const signature = await signWebhookPayload(
        log.payload,
        partner.webhookSecret,
        timestamp
      );

      try {
        const response = await fetch(partner.webhookUrl, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-XPerx-Webhook-Id": payload.id,
            "X-XPerx-Webhook-Version": payload.apiVersion,
            "X-XPerx-Signature": signature,
            "X-XPerx-Timestamp": timestamp.toString(),
          },
          body: log.payload,
        });

        if (response.ok) {
          await this.db
            .update(webhookLogs)
            .set({
              status: "delivered",
              httpStatus: response.status,
              attempts: log.attempts + 1,
              lastAttemptAt: new Date(),
            })
            .where(eq(webhookLogs.id, log.id));
        } else {
          const body = await response.text().catch(() => "");
          await this.scheduleRetry(
            log.id,
            response.status,
            body,
            log.attempts + 1
          );
        }
      } catch (err) {
        await this.scheduleRetry(log.id, 0, String(err), log.attempts + 1);
      }
    }
  }
}
