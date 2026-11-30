import { db } from "@/drizzle";
import { WebhookEventsTable } from "@/drizzle/schema";
import { env } from "@/env/server";
import { metaWebhookStoredEvent } from "@/integrations/inngest/client";
import { sendEventSafely } from "@/integrations/inngest/send";
import {
  createMetaWebhookHandler,
  handleMetaVerification,
} from "@/integrations/meta/webhook";

/**
 * Meta webhooks (WhatsApp Cloud API; Messenger/Instagram later).
 *
 * Capture first: every signed delivery is stored verbatim in `webhook_events`
 * and acknowledged, so nothing received is lost. A new row then queues the
 * `meta/webhook.stored` job, which writes the inbox rows and forwards the
 * delivery to Hermes while the AI owns the chat. Unsigned or wrongly signed
 * requests never reach the database. Retries (identical body) conflict on the
 * hash and queue nothing.
 */
export function GET(request: Request): Response {
  return handleMetaVerification(
    new URL(request.url),
    env.META_WEBHOOK_VERIFY_TOKEN,
  );
}

export const POST = createMetaWebhookHandler({
  appSecret: env.META_APP_SECRET,
  onDelivery: async ({ object, payload, payloadHash }) => {
    const [row] = await db
      .insert(WebhookEventsTable)
      .values({ source: "meta", object, payload, payloadHash })
      .onConflictDoNothing({ target: WebhookEventsTable.payloadHash })
      .returning({ id: WebhookEventsTable.id });
    if (!row) return;
    await sendEventSafely(
      metaWebhookStoredEvent.create({ webhookEventId: row.id }),
      {
        webhookEventId: row.id,
      },
    );
  },
});
