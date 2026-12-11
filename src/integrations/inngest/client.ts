import { eventType, Inngest } from "inngest";
import { z } from "zod";

export const inngest = new Inngest({ id: "gateling" });

export const leadSubmittedEvent = eventType("lead/submitted", {
  schema: z.object({ leadId: z.string() }),
});

export const subscriberCreatedEvent = eventType("subscriber/created", {
  schema: z.object({ subscriberId: z.string() }),
});

export const caseStudyPublishedEvent = eventType("case-study/published", {
  schema: z.object({ caseStudyId: z.string(), slug: z.string() }),
});

export const blogPostPublishedEvent = eventType("blog-post/published", {
  schema: z.object({ blogPostId: z.string(), slug: z.string() }),
});

/** A user proved they own their address — the point a signup becomes a lead. */
export const userEmailVerifiedEvent = eventType("user/email-verified", {
  schema: z.object({ userId: z.string() }),
});

export const leadStatusChangedEvent = eventType("lead/status-changed", {
  schema: z.object({ leadId: z.string(), newStatus: z.string() }),
});

export const bookingConfirmedEvent = eventType("booking/confirmed", {
  schema: z.object({ bookingId: z.string(), startsAt: z.string() }),
});

export const bookingRequestedEvent = eventType("booking/requested", {
  schema: z.object({ bookingId: z.string() }),
});

/** Staff asked for a Meetings room on a booking that has none (backfill / retry). */
export const bookingMeetingRequestedEvent = eventType(
  "booking/meeting-requested",
  { schema: z.object({ bookingId: z.string() }) },
);

export const bookingCancelledEvent = eventType("booking/cancelled", {
  schema: z.object({
    bookingId: z.string(),
    cancelledBy: z.enum(["customer", "admin"]),
  }),
});

export const leadDemoScheduledEvent = eventType("lead/demo-scheduled", {
  schema: z.object({
    leadId: z.string(),
    activityId: z.string(),
    scheduledAt: z.string(),
    /** Absent (older events, sales demos) means the 45-minute demo default. */
    durationMinutes: z.number().int().positive().optional(),
  }),
});

/**
 * The WhatsApp booking bot recorded a client's preferred times (nothing is
 * booked); the owner is emailed to decide.
 */
export const leadCustomTimeRequestedEvent = eventType(
  "lead/custom-time-requested",
  {
    schema: z.object({
      leadId: z.string(),
      activityId: z.string(),
      /** Absent on events sent before the source was recorded. */
      source: z.enum(["ai_chat", "whatsapp"]).optional(),
    }),
  },
);

/**
 * The customer agent booked a consultation (a `demo_scheduled` activity);
 * the owner is emailed and, when possible, messaged on WhatsApp. Ids and the
 * source only: the client's details live in the activity.
 */
export const leadConsultationBookedEvent = eventType(
  "lead/consultation-booked",
  {
    schema: z.object({
      leadId: z.string(),
      activityId: z.string(),
      source: z.enum(["ai_chat", "whatsapp"]),
    }),
  },
);

/** A verified delivery from Gateling Meetings; `id` doubles as the Inngest event id for dedupe. */
export const meetingsWebhookReceivedEvent = eventType(
  "meetings/webhook.received",
  {
    schema: z.object({
      id: z.string(),
      event: z.string(),
      createdAt: z.string(),
      data: z.object({
        meeting: z.object({
          code: z.string(),
          externalRef: z.string().nullable(),
          status: z.string(),
          endedAt: z.string().nullable(),
        }),
        endedBy: z.string().optional(),
      }),
    }),
  },
);

/** A verified Meta delivery was stored in `webhook_events`; turn it into inbox rows. */
export const metaWebhookStoredEvent = eventType("meta/webhook.stored", {
  schema: z.object({ webhookEventId: z.string() }),
});

/** An admin reply is saved as `pending`; send it through the WhatsApp Cloud API. */
export const inboxOutboundRequestedEvent = eventType(
  "inbox/outbound.requested",
  { schema: z.object({ messageId: z.string() }) },
);

/**
 * A customer message got past the junk filter; the in-app agent should answer
 * (debounced per conversation, skipped while a human owns the chat).
 */
export const agentMessageReceivedEvent = eventType("agent/message.received", {
  schema: z.object({ conversationId: z.string() }),
});

/**
 * The customer agent finished a project-discovery interview and stored the
 * brief as a lead activity; the owner is emailed the brief and the internal
 * verdict. Ids and the verdict only: the text lives in the activity.
 */
export const agentBriefSubmittedEvent = eventType("agent/brief.submitted", {
  schema: z.object({
    leadId: z.string(),
    activityId: z.string(),
    verdict: z.enum(["strong", "needs_work", "not_a_fit"]),
  }),
});
