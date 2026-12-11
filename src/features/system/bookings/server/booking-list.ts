import "server-only";

import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  ilike,
  lte,
  or,
  sql,
} from "drizzle-orm";
import { unionAll } from "drizzle-orm/pg-core";

import {
  BookingsTable,
  type BookingStatus,
  bookingStatusValues,
  LeadActivitiesTable,
  LeadsTable,
} from "@/drizzle/schema";
import { BOT_CONSULTATION_MINUTES } from "@/features/system/sales/lib/demo-duration";
import type { Executor } from "@/features/system/sales/server/recompute";

import { AGENT_ACTOR_ID, AGENT_BOOKED_OUTCOME } from "../lib/agent-booking";
import {
  type BookingListRow,
  type RawBookingListRow,
  toBookingListRow,
} from "../lib/booking-list";

export type ListBookingsInput = {
  page: number;
  perPage: number;
  sorting: { id: string; desc: boolean }[];
  globalFilter?: string;
  status?: BookingStatus | "all";
  from?: string;
  to?: string;
};

/**
 * Website bookings and the customer agent's bookings, in one list. Agent
 * bookings are not copied into `bookings`: the lead's `demo_scheduled`
 * activity already holds the slot (`busy.ts`) and owns the Meetings room, and
 * the `bookings` row shape (an account, an email, its own room and customer
 * emails on cancel) does not fit a WhatsApp customer. So the page reads both
 * sources through a UNION ALL and pages over the result in SQL.
 */
function bookingsUnion(db: Executor) {
  const form = db
    .select({
      id: sql<string>`${BookingsTable.id}`.as("id"),
      source: sql<string>`'form'::text`.as("source"),
      leadId: sql<string | null>`null::uuid`.as("leadId"),
      name: sql<string>`${BookingsTable.name}::text`.as("name"),
      email: sql<string | null>`${BookingsTable.email}::text`.as("email"),
      phone: sql<string | null>`${BookingsTable.phone}::text`.as("phone"),
      startsAt: sql<Date | string>`${BookingsTable.startsAt}`.as("startsAt"),
      endsAt: sql<Date | string>`${BookingsTable.endsAt}`.as("endsAt"),
      timezone: sql<string | null>`${BookingsTable.timezone}::text`.as(
        "timezone",
      ),
      status: sql<string>`${BookingsTable.status}::text`.as("status"),
      note: sql<string | null>`${BookingsTable.customerNote}`.as("note"),
      meetingCode: sql<string | null>`${BookingsTable.meetingCode}::text`.as(
        "meetingCode",
      ),
      createdAt: sql<Date | string>`${BookingsTable.createdAt}`.as("createdAt"),
    })
    .from(BookingsTable);

  // Same rule as getScheduledDemos: the lead's latest demo_scheduled activity
  // (by createdAt, then occurredAt) is the one holding a slot.
  const latestDemoId = sql`(
    select latest."id" from "lead_activities" latest
    where latest."leadId" = ${LeadActivitiesTable.leadId}
      and latest."type" = 'demo_scheduled'
    order by latest."createdAt" desc, latest."occurredAt" desc
    limit 1
  )`;

  const agent = db
    .select({
      id: sql<string>`${LeadActivitiesTable.id}`.as("id"),
      source: sql<string>`case when ${LeadActivitiesTable.outcome} = ${AGENT_BOOKED_OUTCOME.whatsapp} then 'whatsapp' else 'ai_chat' end`.as(
        "source",
      ),
      leadId: sql<string | null>`${LeadsTable.id}`.as("leadId"),
      name: sql<string>`${LeadsTable.name}::text`.as("name"),
      email: sql<string | null>`${LeadsTable.email}::text`.as("email"),
      phone: sql<
        string | null
      >`coalesce(${LeadsTable.whatsappPhone}, ${LeadsTable.phone})::text`.as(
        "phone",
      ),
      startsAt: sql<Date | string>`${LeadActivitiesTable.nextActionAt}`.as(
        "startsAt",
      ),
      endsAt: sql<
        Date | string
      >`${LeadActivitiesTable.nextActionAt} + make_interval(mins => coalesce(${LeadActivitiesTable.durationMinutes}, ${BOT_CONSULTATION_MINUTES}))`.as(
        "endsAt",
      ),
      timezone: sql<string | null>`null::text`.as("timezone"),
      status: sql<string>`case
        when ${LeadActivitiesTable.id} <> ${latestDemoId} then 'cancelled'
        when ${LeadsTable.pipelineStatus} = 'demo_scheduled' then 'confirmed'
        when ${LeadsTable.pipelineStatus} in ('demo_done', 'won') then 'completed'
        else 'cancelled' end`.as("status"),
      note: sql<string | null>`${LeadActivitiesTable.notes}`.as("note"),
      meetingCode: sql<string | null>`null::text`.as("meetingCode"),
      createdAt: sql<Date | string>`${LeadActivitiesTable.createdAt}`.as(
        "createdAt",
      ),
    })
    .from(LeadActivitiesTable)
    .innerJoin(LeadsTable, eq(LeadsTable.id, LeadActivitiesTable.leadId))
    .where(
      and(
        eq(LeadActivitiesTable.type, "demo_scheduled"),
        eq(LeadActivitiesTable.createdBy, AGENT_ACTOR_ID),
        sql`${LeadActivitiesTable.nextActionAt} is not null`,
      ),
    );

  return db.$with("all_bookings").as(unionAll(form, agent));
}

/** The input's date as an ISO instant; undefined when missing or invalid. */
function isoInstant(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

/** The count and page queries over the union (built, not run). */
export function bookingListQueries(db: Executor, input: ListBookingsInput) {
  const all = bookingsUnion(db);

  const conditions = [];
  if (input.status && input.status !== "all")
    conditions.push(eq(all.status, input.status));
  // The union's columns are untyped to drizzle, so a Date param would reach
  // postgres-js raw; pass an ISO string cast to timestamptz instead.
  const from = isoInstant(input.from);
  const to = isoInstant(input.to);
  if (from) conditions.push(gte(all.startsAt, sql`${from}::timestamptz`));
  if (to) conditions.push(lte(all.startsAt, sql`${to}::timestamptz`));
  const search = input.globalFilter?.trim();
  if (search) {
    const like = `%${search}%`;
    conditions.push(
      or(ilike(all.name, like), ilike(all.email, like), ilike(all.phone, like)),
    );
  }
  const where = conditions.length > 0 ? and(...conditions) : undefined;

  const firstSort = input.sorting[0];
  // The enum's declared order, not the alphabetical order of the text the
  // union holds.
  const statusRank = sql`array_position(array[${sql.join(
    bookingStatusValues.map((value) => sql`${value}`),
    sql`, `,
  )}]::text[], ${all.status})`;
  const orderBy =
    firstSort?.id === "status"
      ? [
          firstSort.desc ? desc(statusRank) : asc(statusRank),
          desc(all.startsAt),
        ]
      : firstSort?.id === "startsAt" && !firstSort.desc
        ? [asc(all.startsAt), asc(all.id)]
        : [desc(all.startsAt), desc(all.id)];

  return {
    count: () => db.with(all).select({ total: count() }).from(all).where(where),
    page: (page: number) =>
      db
        .with(all)
        .select()
        .from(all)
        .where(where)
        .orderBy(...orderBy)
        .limit(input.perPage)
        .offset((page - 1) * input.perPage),
  };
}

export async function listBookings(
  db: Executor,
  input: ListBookingsInput,
  businessTimezone: string,
): Promise<{ rows: BookingListRow[]; pageCount: number; total: number }> {
  const queries = bookingListQueries(db, input);
  const [{ total }] = await queries.count();
  const pageCount = Math.max(1, Math.ceil(Number(total) / input.perPage));
  const page = Math.min(input.page, pageCount);
  const raw: RawBookingListRow[] = await queries.page(page);

  return {
    rows: raw.map((row) => toBookingListRow(row, businessTimezone)),
    pageCount,
    total: Number(total),
  };
}
