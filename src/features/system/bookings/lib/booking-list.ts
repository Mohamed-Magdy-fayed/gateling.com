import type { BookingStatus } from "@/drizzle/schemas/portfolio/bookings-table";

import { type BookingSource, parseClientDetails } from "./agent-booking";

/**
 * One row of the admin Call Bookings page: a website booking (`form`, a
 * `bookings` row) or a consultation the customer agent booked (`ai_chat` /
 * `whatsapp`, a lead's `demo_scheduled` activity). Agent rows have no
 * account, so no email is guaranteed and no booking actions apply; staff act
 * on them from the lead (`leadId`).
 */
export type BookingListRow = {
  id: string;
  source: BookingSource;
  leadId: string | null;
  name: string;
  email: string | null;
  phone: string | null;
  startsAt: Date;
  endsAt: Date;
  timezone: string | null;
  status: BookingStatus;
  customerNote: string | null;
  meetingCode: string | null;
  createdAt: Date;
};

/** What the union query returns before mapping (timestamps may arrive as strings). */
export type RawBookingListRow = {
  id: string;
  source: string;
  leadId: string | null;
  name: string;
  email: string | null;
  phone: string | null;
  startsAt: Date | string;
  endsAt: Date | string;
  timezone: string | null;
  status: string;
  note: string | null;
  meetingCode: string | null;
  createdAt: Date | string;
};

const STATUSES: readonly BookingStatus[] = [
  "requested",
  "confirmed",
  "cancelled",
  "completed",
  "no_show",
];

function toDate(value: Date | string): Date {
  return value instanceof Date ? value : new Date(value);
}

function toSource(value: string): BookingSource {
  return value === "ai_chat" || value === "whatsapp" ? value : "form";
}

function toStatus(value: string): BookingStatus {
  return (STATUSES as readonly string[]).includes(value)
    ? (value as BookingStatus)
    : "confirmed";
}

/**
 * Maps a raw union row. For agent rows the note is the client's need (read
 * from the activity notes), the phone is the number they booked with, and the
 * timezone is the business timezone the times were offered in.
 */
export function toBookingListRow(
  raw: RawBookingListRow,
  businessTimezone: string,
): BookingListRow {
  const source = toSource(raw.source);
  const base = {
    id: raw.id,
    source,
    leadId: raw.leadId,
    name: raw.name,
    email: raw.email,
    startsAt: toDate(raw.startsAt),
    endsAt: toDate(raw.endsAt),
    status: toStatus(raw.status),
    meetingCode: raw.meetingCode,
    createdAt: toDate(raw.createdAt),
  };
  if (source === "form") {
    return {
      ...base,
      phone: raw.phone,
      timezone: raw.timezone,
      customerNote: raw.note,
    };
  }
  const details = parseClientDetails(raw.note);
  return {
    ...base,
    phone: details.whatsappPhone ?? raw.phone,
    timezone: businessTimezone,
    customerNote: details.need,
  };
}

/**
 * Status of an agent booking from its lead, mirroring what holds the slot in
 * `getScheduledDemos`: only the lead's latest `demo_scheduled` activity
 * counts, and only while the lead is still `demo_scheduled`. A superseded or
 * abandoned one reads as cancelled; a demo that happened as completed. (The
 * list computes the same rule in SQL; this is its tested statement.)
 */
export function agentBookingStatus(input: {
  isLatestDemo: boolean;
  pipelineStatus: string;
}): BookingStatus {
  if (!input.isLatestDemo) return "cancelled";
  if (input.pipelineStatus === "demo_scheduled") return "confirmed";
  if (input.pipelineStatus === "demo_done" || input.pipelineStatus === "won") {
    return "completed";
  }
  return "cancelled";
}
