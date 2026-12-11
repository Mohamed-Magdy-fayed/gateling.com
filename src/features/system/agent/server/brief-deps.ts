import "server-only";

import { and, eq } from "drizzle-orm";

import { db } from "@/drizzle";
import {
  InboxConversationsTable,
  LeadsTable,
  UsersTable,
} from "@/drizzle/schema";
import {
  AGENT_ACTOR_ID,
  AGENT_LEAD_SOURCE,
  agentSourceOfChannel,
} from "@/features/system/bookings/lib/agent-booking";
import { lockBookingWrites } from "@/features/system/bookings/server/booking-lock";
import { findOrCreateLead } from "@/features/system/bookings/server/bot-service";
import { logActivityInTx } from "@/features/system/sales/server/service";
import { agentBriefSubmittedEvent } from "@/integrations/inngest/client";
import { sendEventSafely } from "@/integrations/inngest/send";
import { redisClient } from "@/integrations/redis";
import { phoneMatchTail } from "@/lib/phone";

import {
  type BriefDeliveryDeps,
  type BriefDelivery,
  deliverBrief,
} from "../lib/brief";
import { cairoDayKey, secondsUntilCairoMidnight } from "../lib/limits";

const GRACE_SECONDS = 60 * 60;

const claimKey = (conversationId: string, now: Date) =>
  `agent:brief:${cairoDayKey(now)}:${conversationId}`;

/** One brief per conversation per Cairo day. Fails open if Redis is down. */
async function claim(conversationId: string, now: Date): Promise<boolean> {
  try {
    const result = await redisClient.set(claimKey(conversationId, now), "1", {
      nx: true,
      ex: secondsUntilCairoMidnight(now) + GRACE_SECONDS,
    });
    return result === "OK";
  } catch (error) {
    console.error("[agent] brief guard unavailable", error);
    return true;
  }
}

async function release(conversationId: string, now: Date): Promise<void> {
  try {
    await redisClient.del(claimKey(conversationId, now));
  } catch {
    // Nothing to do: the guard simply expires at midnight.
  }
}

/**
 * Finds the lead for this conversation and appends the brief to its timeline.
 * Order: the lead the conversation is already linked to; else the lead for the
 * phone (WhatsApp number, or one typed in the web chat), the same last-ten-
 * digits rule the booking bot uses; else a new phone-less prospect for a web
 * visitor. The conversation is then linked to the lead.
 */
async function record(
  input: Parameters<BriefDeliveryDeps["record"]>[0],
): ReturnType<BriefDeliveryDeps["record"]> {
  const { conversationId, contact, outcome, notes } = input;
  return db.transaction(async (tx) => {
    await lockBookingWrites(tx);

    const [conversation] = await tx
      .select({
        leadId: InboxConversationsTable.leadId,
        userId: InboxConversationsTable.userId,
      })
      .from(InboxConversationsTable)
      .where(eq(InboxConversationsTable.id, conversationId))
      .limit(1);

    let leadId: string | null = null;
    if (conversation?.leadId) {
      const [linked] = await tx
        .select({ id: LeadsTable.id })
        .from(LeadsTable)
        .where(
          and(
            eq(LeadsTable.id, conversation.leadId),
            eq(LeadsTable.kind, "prospect"),
          ),
        )
        .limit(1);
      leadId = linked?.id ?? null;
    }

    const tail = contact.phone ? phoneMatchTail(contact.phone) : null;
    if (!leadId && contact.phone && tail) {
      const found = await findOrCreateLead(
        tx,
        tail,
        {
          name: contact.name,
          businessName: contact.business || "Not provided",
          whatsappPhone: contact.phone,
        },
        AGENT_ACTOR_ID,
        AGENT_LEAD_SOURCE[agentSourceOfChannel(contact.channel)],
      );
      leadId = found.lead.id;
    }

    if (!leadId) {
      // A visitor who gave no phone: keep what we know (a signed-in user's
      // email) so the owner can still follow up.
      const [user] = conversation?.userId
        ? await tx
            .select({ email: UsersTable.email })
            .from(UsersTable)
            .where(eq(UsersTable.id, conversation.userId))
            .limit(1)
        : [];
      const [created] = await tx
        .insert(LeadsTable)
        .values({
          kind: "prospect",
          name: contact.name,
          company: contact.business || null,
          email: user?.email ?? null,
          source: "site_agent",
          updatedBy: AGENT_ACTOR_ID,
        })
        .returning({ id: LeadsTable.id });
      leadId = created.id;
    }

    const { activityId } = await logActivityInTx(
      tx,
      {
        leadId,
        type: "note",
        channel: contact.channel === "whatsapp" ? "whatsapp" : null,
        outcome,
        notes,
      },
      AGENT_ACTOR_ID,
    );

    if (conversation && !conversation.leadId) {
      await tx
        .update(InboxConversationsTable)
        .set({ leadId })
        .where(eq(InboxConversationsTable.id, conversationId));
    }
    return { leadId, activityId };
  });
}

const defaultDeps: BriefDeliveryDeps = {
  claim,
  release,
  record,
  notify: async (event) => {
    await sendEventSafely(agentBriefSubmittedEvent.create(event), {
      leadId: event.leadId,
      activityId: event.activityId,
    });
  },
  now: () => new Date(),
};

export const deliverBriefToOwner = (delivery: BriefDelivery) =>
  deliverBrief(delivery, defaultDeps);
