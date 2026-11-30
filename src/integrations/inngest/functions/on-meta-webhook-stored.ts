import crypto from "node:crypto";
import { eq } from "drizzle-orm";

import { db } from "@/drizzle";
import { WebhookEventsTable } from "@/drizzle/schema";
import { env } from "@/env/server";
import { parseWhatsAppDelivery } from "@/features/system/inbox/server/parse-delivery";
import {
  applyStatus,
  ingestInbound,
} from "@/features/system/inbox/server/service";
import { signMetaWebhook } from "@/integrations/meta/webhook";
import { inngest, metaWebhookStoredEvent } from "../client";

const FORWARD_TIMEOUT_MS = 10_000;

/**
 * Turn a stored Meta delivery into inbox rows, then hand it to Hermes — but
 * only when at least one message belongs to a conversation the AI still owns.
 * Hermes verifies Meta's signature, so the body is re-signed with the app
 * secret (it never sees whether the bytes came from Meta or from us).
 */
export const onMetaWebhookStored = inngest.createFunction(
  { id: "on-meta-webhook-stored", triggers: [metaWebhookStoredEvent] },
  async ({ event, step }) => {
    const row = await step.run("load", () =>
      db.query.WebhookEventsTable.findFirst({
        where: eq(WebhookEventsTable.id, event.data.webhookEventId),
      }),
    );
    if (!row) return { skipped: "missing" };
    if (row.processedAt) return { skipped: "already_processed" };

    const parsed = parseWhatsAppDelivery(row.payload);

    const aiOwned = await step.run("ingest", async () => {
      let ai = 0;
      for (const message of parsed.inbound) {
        const result = await ingestInbound(message);
        if (result.messageInserted && result.owner === "ai") ai += 1;
      }
      for (const status of parsed.statuses) await applyStatus(status);
      return ai;
    });

    // Deliveries with no customer message (receipts only) never need Hermes,
    // and a delivery whose chats are all human-owned must not reach it.
    const shouldForward =
      aiOwned > 0 ||
      (parsed.inbound.length === 0 && parsed.statuses.length === 0);

    let forwarded = false;
    if (shouldForward && env.HERMES_WEBHOOK_URL && env.META_APP_SECRET) {
      const url = env.HERMES_WEBHOOK_URL;
      const secret = env.META_APP_SECRET;
      forwarded = await step.run("forward-to-hermes", async () => {
        const body = JSON.stringify(row.payload);
        const res = await fetch(url, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-hub-signature-256": signMetaWebhook(secret, body),
            "x-gateling-forwarded": crypto.randomUUID(),
          },
          body,
          signal: AbortSignal.timeout(FORWARD_TIMEOUT_MS),
        });
        if (!res.ok) throw new Error(`Hermes answered ${res.status}`);
        return true;
      });
    }

    await step.run("mark-processed", () =>
      db
        .update(WebhookEventsTable)
        .set({ processedAt: new Date() })
        .where(eq(WebhookEventsTable.id, row.id)),
    );
    return {
      messages: parsed.inbound.length,
      statuses: parsed.statuses.length,
      forwarded,
    };
  },
);
