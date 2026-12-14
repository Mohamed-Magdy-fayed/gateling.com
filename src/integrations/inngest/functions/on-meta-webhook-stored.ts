import crypto from "node:crypto";
import { eq } from "drizzle-orm";

import { db } from "@/drizzle";
import { WebhookEventsTable } from "@/drizzle/schema";
import { env } from "@/env/server";
import {
  agentOnWhatsAppMode,
  hermesPayload,
  isB2olakCodeRequest,
  isOwnerSender,
  routeWhatsAppInbound,
  shouldForwardToHermes,
} from "@/features/system/agent/lib/whatsapp-routing";
import { intakeWhatsAppMessage } from "@/features/system/agent/server/whatsapp-intake";
import {
  isAgentOnWhatsAppEnabled,
  whatsappIntakeDeps,
} from "@/features/system/agent/server/whatsapp-intake-deps";
import { getOwnerWhatsAppNumber } from "@/features/system/bookings/server/owner-alert";
import { parseWhatsAppDelivery } from "@/features/system/inbox/server/parse-delivery";
import {
  applyStatus,
  ingestInbound,
} from "@/features/system/inbox/server/service";
import { signMetaWebhook } from "@/integrations/meta/webhook";
import { inngest, metaWebhookStoredEvent } from "../client";

const FORWARD_TIMEOUT_MS = 10_000;

/**
 * Turn a stored Meta delivery into inbox rows, then route each new customer
 * message (ADR-0013, `whatsapp-routing.ts`):
 *
 * - the owner's own number → the personal Hermes, re-signed with the app
 *   secret (Hermes verifies Meta's signature and never sees whether the bytes
 *   came from Meta or from us); only the owner's messages are in that body;
 * - everyone else → the junk filter and limits, then the debounced in-app
 *   agent, whose replies go out through the Cloud API sender;
 * - human-owned chats → nobody;
 * - b2olak sign-in code requests ("كود بقولك", "b2olak code") → b2olak,
 *   signed with B2OLAK_FORWARD_SECRET, which replies with the code itself.
 *   With either b2olak variable unset they are routed like any other message.
 *
 * With the agent switched off for WhatsApp (setting 00026), or with no usable
 * OWNER_WHATSAPP_NUMBER (the owner could not be told apart from customers;
 * logged as `owner_number_missing`), every AI-owned delivery is forwarded to
 * Hermes whole, as before. The delivery itself is
 * read outside the steps and step results hold ids and codes only, never
 * message text or phone numbers.
 */
export const onMetaWebhookStored = inngest.createFunction(
  { id: "on-meta-webhook-stored", triggers: [metaWebhookStoredEvent] },
  async ({ event, step }) => {
    const row = await db.query.WebhookEventsTable.findFirst({
      where: eq(WebhookEventsTable.id, event.data.webhookEventId),
    });
    if (!row) return { skipped: "missing" };

    const already = await step.run("check-processed", () =>
      Boolean(row.processedAt),
    );
    if (already) return { skipped: "already_processed" };

    const parsed = parseWhatsAppDelivery(row.payload);
    const ownerNumber = getOwnerWhatsAppNumber();

    // Inside a step, so the warning is logged once per run, not on every replay.
    const agentOnWhatsApp = await step.run("agent-switch", async () => {
      const mode = agentOnWhatsAppMode(
        await isAgentOnWhatsAppEnabled(),
        ownerNumber,
      );
      if (mode.warning) {
        console.warn("[agent] whatsapp agent off for this delivery", {
          webhookEventId: row.id,
          code: mode.warning,
        });
      }
      return mode.agentOnWhatsApp;
    });

    // One step per message: a stored message's result (its id, owner and
    // `inserted`) is memoised, so a later failure and retry cannot turn it
    // into an "already stored" Meta retry and lose its routing.
    const ingested = [];
    for (const message of parsed.inbound) {
      ingested.push(
        await step.run(`ingest-${message.waMessageId}`, async () => {
          const result = await ingestInbound(message);
          return {
            waMessageId: message.waMessageId,
            messageId: result.messageId,
            conversationOwner: result.owner,
            inserted: result.messageInserted,
            fromOwner: isOwnerSender(message.waId, ownerNumber),
          };
        }),
      );
    }

    if (parsed.statuses.length > 0) {
      await step.run("apply-statuses", async () => {
        for (const status of parsed.statuses) await applyStatus(status);
        return parsed.statuses.length;
      });
    }

    const b2olakForward =
      env.B2OLAK_CODE_WEBHOOK_URL && env.B2OLAK_FORWARD_SECRET
        ? {
            url: env.B2OLAK_CODE_WEBHOOK_URL,
            secret: env.B2OLAK_FORWARD_SECRET,
          }
        : null;
    const codeRequestIds = new Set(
      b2olakForward
        ? parsed.inbound
            .filter((message) => isB2olakCodeRequest(message.body))
            .map((message) => message.waMessageId)
        : [],
    );

    const routed = ingested.map((message) => ({
      ...message,
      route: routeWhatsAppInbound({
        ...message,
        agentOnWhatsApp,
        b2olakCode: codeRequestIds.has(message.waMessageId),
      }),
    }));

    // Customer replies first: a Hermes outage (the forward throws and the
    // run retries) must not hold back the agent in a mixed delivery. Done
    // intake steps are memoised and not repeated on that retry.
    const agentOutcomes: string[] = [];
    for (const message of routed) {
      if (message.route !== "agent" || !message.messageId) continue;
      const messageId = message.messageId;
      const { outcome } = await step.run(`agent-intake-${messageId}`, () =>
        intakeWhatsAppMessage(messageId, whatsappIntakeDeps),
      );
      console.info("[agent] whatsapp intake", { messageId, outcome });
      agentOutcomes.push(outcome);
    }

    // Sign-in codes are time-critical, so they go out before Hermes.
    const toB2olak = new Set(
      routed
        .filter((message) => message.route === "b2olak")
        .map((message) => message.waMessageId),
    );
    if (b2olakForward && toB2olak.size > 0) {
      const { url, secret } = b2olakForward;
      await step.run("forward-to-b2olak", async () => {
        const body = JSON.stringify(hermesPayload(row.payload, toB2olak));
        const res = await fetch(url, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-gateling-signature": signMetaWebhook(secret, body),
          },
          body,
          signal: AbortSignal.timeout(FORWARD_TIMEOUT_MS),
        });
        if (!res.ok) throw new Error(`b2olak answered ${res.status}`);
        return toB2olak.size;
      });
    }

    const shouldForward = shouldForwardToHermes({
      routes: routed.map((message) => message.route),
      statusCount: parsed.statuses.length,
    });

    let forwarded = false;
    if (shouldForward && env.HERMES_WEBHOOK_URL && env.META_APP_SECRET) {
      const url = env.HERMES_WEBHOOK_URL;
      const secret = env.META_APP_SECRET;
      const keep = new Set(
        routed
          .filter((message) => message.route === "hermes")
          .map((message) => message.waMessageId),
      );
      forwarded = await step.run("forward-to-hermes", async () => {
        // Code requests never reach Hermes, even in the legacy mode.
        const payload =
          agentOnWhatsApp || toB2olak.size > 0
            ? hermesPayload(row.payload, keep)
            : row.payload;
        const body = JSON.stringify(payload);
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
      toHermes: routed.filter((message) => message.route === "hermes").length,
      toB2olak: toB2olak.size,
      toAgent: agentOutcomes,
    };
  },
);
