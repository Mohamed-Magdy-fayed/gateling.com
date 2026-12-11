import "server-only";

import { addDays } from "date-fns";
import { asc, eq } from "drizzle-orm";

import type { db as database } from "@/drizzle";
import { LeadsTable, SettingsTable } from "@/drizzle/schema";
import { leadPhoneTailMatches } from "@/features/system/inbox/server/phone-match";
import { BOT_CONSULTATION_MINUTES } from "@/features/system/sales/lib/demo-duration";
import type { Executor } from "@/features/system/sales/server/recompute";
import { logActivityInTx } from "@/features/system/sales/server/service";
import {
  DEFAULT_BOOKING_BOT_SLOTS_PER_DAY,
  SYSTEM_SETTING_CODE,
} from "@/features/system/settings/lib/system-settings-registry";
import {
  leadConsultationBookedEvent,
  leadCustomTimeRequestedEvent,
  leadDemoScheduledEvent,
} from "@/integrations/inngest/client";
import { sendEventSafely } from "@/integrations/inngest/send";
import { phoneMatchTail } from "@/lib/phone";

import {
  AGENT_BOOKED_OUTCOME,
  AGENT_CUSTOM_TIME_OUTCOME,
  AGENT_LEAD_SOURCE,
  type AgentBookingSource,
  agentSourceLabel,
  formatClientDetails,
} from "../lib/agent-booking";
import {
  isOfferedSlot,
  type OfferedDay,
  offeredSlots,
  toBusinessIso,
} from "../lib/bot-slots";
import { getBookingSettings } from "../lib/settings";
import { overPhoneBudget } from "./bot-rate-limit";
import type {
  BookConsultationInput,
  ListSlotsInput,
  RequestCustomTimeInput,
} from "./bot-schemas";
import { lockBookingWrites } from "./booking-lock";
import { getBusyIntervals, getScheduledDemos } from "./busy";

type Db = typeof database;

/**
 * What the WhatsApp booking bot can do (bookings/server/bot-service.ts): see a few open
 * slots, book one, or ask for another time. Plain typed functions over a
 * database handle; the MCP server is a thin wrapper.
 */

export type BookingBotErrorCode =
  | "booking_disabled"
  | "slot_unavailable"
  | "already_booked"
  | "rate_limited"
  | "invalid_phone";

export class BookingBotError extends Error {
  constructor(
    readonly code: BookingBotErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "BookingBotError";
  }
}

async function getSlotsPerDay(db: Pick<Db, "select">): Promise<number> {
  const [row] = await db
    .select({ amount: SettingsTable.amount })
    .from(SettingsTable)
    .where(eq(SettingsTable.code, SYSTEM_SETTING_CODE.BOOKING_BOT_SLOTS_PER_DAY))
    .limit(1);
  return row?.amount != null && row.amount > 0
    ? row.amount
    : DEFAULT_BOOKING_BOT_SLOTS_PER_DAY;
}

export type ListedSlots = {
  timezone: string;
  slotMinutes: number;
  days: OfferedDay[];
};

/** At most N open 30-minute slots per day, earliest first, never more. */
export async function listAvailableSlots(
  db: Db,
  input: ListSlotsInput,
  now: Date = new Date(),
): Promise<ListedSlots> {
  const settings = await getBookingSettings(db);
  if (!settings.enabled) {
    throw new BookingBotError(
      "booking_disabled",
      "Online booking is switched off. Offer request_custom_time instead.",
    );
  }
  const [perDay, busy] = await Promise.all([
    getSlotsPerDay(db),
    getBusyIntervals(db, settings, now),
  ]);
  return {
    timezone: settings.timezone,
    slotMinutes: BOT_CONSULTATION_MINUTES,
    days: offeredSlots(settings, busy, perDay, now, input.days),
  };
}

type LeadRef = { id: string };

/**
 * The prospect this phone belongs to, by the same last-ten-digits rule the
 * inbox uses, or a new one (`leadSource`: `whatsapp_bot` from WhatsApp,
 * `site_agent` from the site chat; see `AGENT_LEAD_SOURCE`). It is a `prospect` row
 * because only prospects carry a pipeline and a demo room; the contact-form
 * `inbound` kind cannot hold either. A phone that only matches a contact-form
 * lead gets its own prospect row rather than having that lead's kind flipped.
 * Existing leads are never edited: what the client typed goes on the timeline.
 */
export async function findOrCreateLead(
  tx: Executor,
  tail: string,
  input: { name: string; businessName: string; whatsappPhone: string },
  actorId: string,
  leadSource: string,
): Promise<{ lead: LeadRef; matchedLeadIds: string[] }> {
  const matches = await tx
    .select({
      id: LeadsTable.id,
      kind: LeadsTable.kind,
    })
    .from(LeadsTable)
    .where(leadPhoneTailMatches(tail))
    .orderBy(asc(LeadsTable.createdAt));
  const matchedLeadIds = matches.map((row) => row.id);
  const existing = matches.find((row) => row.kind === "prospect");
  if (existing) {
    return {
      lead: { id: existing.id },
      matchedLeadIds,
    };
  }

  const [created] = await tx
    .insert(LeadsTable)
    .values({
      kind: "prospect",
      name: input.name,
      company: input.businessName,
      phone: input.whatsappPhone,
      whatsappPhone: input.whatsappPhone,
      whatsappStatus: "confirmed",
      source: leadSource,
      updatedBy: actorId,
    })
    .returning({ id: LeadsTable.id });
  return {
    lead: { id: created.id },
    matchedLeadIds: [...matchedLeadIds, created.id],
  };
}

export type BookedConsultation = {
  startsAt: string;
  durationMinutes: number;
};

/**
 * Books one 30-minute consultation, auto-confirmed. In one transaction under
 * the bot-write lock: the slot must be one `list_available_slots` would show
 * right now (so it is free of bookings, blackouts and other demos), and the
 * phone must have no upcoming demo. It is recorded as the lead's
 * `demo_scheduled` activity, so the existing `lead/demo-scheduled` job opens
 * the Meetings room; the guest link arrives later on the lead page. The
 * outcome records the source (site chat or WhatsApp), which the Call Bookings
 * page shows, and `lead/consultation-booked` alerts the owner.
 */
export async function bookConsultation(
  db: Db,
  actorId: string,
  input: BookConsultationInput,
  source: AgentBookingSource,
  now: Date = new Date(),
): Promise<BookedConsultation> {
  const tail = phoneMatchTail(input.whatsappPhone);
  if (!tail) {
    throw new BookingBotError("invalid_phone", "Invalid phone number.");
  }
  if (await overPhoneBudget(tail)) {
    throw new BookingBotError(
      "rate_limited",
      "Too many booking attempts for this number. Try again later.",
    );
  }

  const startsAt = new Date(input.startsAt);
  const booked = await db.transaction(async (tx) => {
    await lockBookingWrites(tx);

    const settings = await getBookingSettings(tx);
    if (!settings.enabled) {
      throw new BookingBotError(
        "booking_disabled",
        "Online booking is switched off. Offer request_custom_time instead.",
      );
    }
    const [perDay, busy] = await Promise.all([
      getSlotsPerDay(tx),
      getBusyIntervals(tx, settings, now),
    ]);
    if (!isOfferedSlot(startsAt, settings, busy, perDay, now)) {
      throw new BookingBotError(
        "slot_unavailable",
        "That time is not available. Call list_available_slots and offer one of the times it returns.",
      );
    }

    const { lead, matchedLeadIds } = await findOrCreateLead(
      tx,
      tail,
      input,
      actorId,
      AGENT_LEAD_SOURCE[source],
    );

    const demos = await getScheduledDemos(tx, now, addDays(now, 3650));
    if (
      demos.some(
        (demo) => matchedLeadIds.includes(demo.leadId) && demo.endsAt > now,
      )
    ) {
      throw new BookingBotError(
        "already_booked",
        "This number already has an upcoming consultation. Only one can be booked at a time.",
      );
    }

    const { activityId } = await logActivityInTx(
      tx,
      {
        leadId: lead.id,
        type: "demo_scheduled",
        channel: "whatsapp",
        outcome: AGENT_BOOKED_OUTCOME[source],
        notes: formatClientDetails(input, [
          `Booked by the AI agent in ${agentSourceLabel(source)} (${BOT_CONSULTATION_MINUTES} min).`,
          ...(input.locale ? [`Language: ${input.locale}`] : []),
        ]),
        nextActionAt: startsAt,
        pipelineStatus: "demo_scheduled",
        durationMinutes: BOT_CONSULTATION_MINUTES,
      },
      actorId,
    );
    return { lead, activityId, timezone: settings.timezone };
  });

  // Outside the transaction: the room is made in the background (Inngest) and
  // a lost event only leaves the room missing, never the booking.
  await sendEventSafely(
    leadDemoScheduledEvent.create({
      leadId: booked.lead.id,
      activityId: booked.activityId,
      scheduledAt: startsAt.toISOString(),
      durationMinutes: BOT_CONSULTATION_MINUTES,
    }),
    { leadId: booked.lead.id, activityId: booked.activityId },
  );
  // The owner hears about every agent booking (email, and WhatsApp when it can).
  await sendEventSafely(
    leadConsultationBookedEvent.create({
      leadId: booked.lead.id,
      activityId: booked.activityId,
      source,
    }),
    { leadId: booked.lead.id, activityId: booked.activityId },
  );

  return {
    startsAt: toBusinessIso(startsAt, booked.timezone),
    durationMinutes: BOT_CONSULTATION_MINUTES,
  };
}

/**
 * Stores the client's preferred times on the lead's timeline and emails the
 * owner (Inngest `lead/custom-time-requested`). Books nothing; the owner
 * decides and answers the client.
 */
export async function requestCustomTime(
  db: Db,
  actorId: string,
  input: RequestCustomTimeInput,
  source: AgentBookingSource,
): Promise<{ received: true }> {
  const tail = phoneMatchTail(input.whatsappPhone);
  if (!tail) {
    throw new BookingBotError("invalid_phone", "Invalid phone number.");
  }
  if (await overPhoneBudget(tail)) {
    throw new BookingBotError(
      "rate_limited",
      "Too many requests for this number. Try again later.",
    );
  }

  const saved = await db.transaction(async (tx) => {
    await lockBookingWrites(tx);
    const { lead } = await findOrCreateLead(
      tx,
      tail,
      input,
      actorId,
      AGENT_LEAD_SOURCE[source],
    );
    const { activityId } = await logActivityInTx(
      tx,
      {
        leadId: lead.id,
        type: "note",
        channel: "whatsapp",
        outcome: AGENT_CUSTOM_TIME_OUTCOME[source],
        notes: formatClientDetails(input, [
          `Asked for a custom consultation time through the AI agent in ${agentSourceLabel(source)}. Nothing was booked.`,
          `Preferred times: ${input.preferredTimes.join(" | ")}`,
        ]),
      },
      actorId,
    );
    return { leadId: lead.id, activityId };
  });

  await sendEventSafely(
    leadCustomTimeRequestedEvent.create({ ...saved, source }),
    saved,
  );
  return { received: true };
}
