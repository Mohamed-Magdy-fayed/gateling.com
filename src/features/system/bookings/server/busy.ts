import "server-only";

import { addDays } from "date-fns";
import { and, desc, eq, gte, isNotNull, lte } from "drizzle-orm";

import {
  BookingBlackoutsTable,
  BookingsTable,
  LeadActivitiesTable,
  LeadsTable,
} from "@/drizzle/schema";
import type { Executor } from "@/features/system/sales/server/recompute";

import { demoBusyInterval } from "../lib/bot-slots";
import type { BookingSettings } from "../lib/settings";
import type { BusyInterval } from "../lib/slots";

export type ScheduledDemo = BusyInterval & { leadId: string };

/**
 * Every lead's current scheduled demo, any source (sales pipeline or the
 * WhatsApp bot). A demo counts only while its lead is still `demo_scheduled`,
 * and only the lead's latest `demo_scheduled` activity counts: logging a new
 * one moves the same room, so an older time is no longer held. Past demos and
 * ones beyond the horizon are dropped.
 */
export async function getScheduledDemos(
  db: Executor,
  now: Date,
  horizonEnd: Date,
): Promise<ScheduledDemo[]> {
  const rows = await db
    .selectDistinctOn([LeadActivitiesTable.leadId], {
      leadId: LeadActivitiesTable.leadId,
      startsAt: LeadActivitiesTable.nextActionAt,
      durationMinutes: LeadActivitiesTable.durationMinutes,
    })
    .from(LeadActivitiesTable)
    .innerJoin(LeadsTable, eq(LeadsTable.id, LeadActivitiesTable.leadId))
    .where(
      and(
        eq(LeadActivitiesTable.type, "demo_scheduled"),
        isNotNull(LeadActivitiesTable.nextActionAt),
        eq(LeadsTable.kind, "prospect"),
        eq(LeadsTable.pipelineStatus, "demo_scheduled"),
      ),
    )
    .orderBy(
      LeadActivitiesTable.leadId,
      desc(LeadActivitiesTable.createdAt),
      desc(LeadActivitiesTable.occurredAt),
    );

  return rows.flatMap((row) => {
    if (!row.startsAt) return [];
    const interval = demoBusyInterval(row.startsAt, row.durationMinutes);
    if (interval.endsAt < now || interval.startsAt > horizonEnd) return [];
    return [{ leadId: row.leadId, ...interval }];
  });
}

/**
 * Everything that makes a time unavailable, for the website's
 * `bookings.getAvailability` and the booking bot alike: confirmed bookings,
 * blackouts, and scheduled lead demos at their real length (so a demo logged
 * on the sales pipeline can never be double-booked by either path).
 */
export async function getBusyIntervals(
  db: Executor,
  settings: BookingSettings,
  now: Date,
): Promise<BusyInterval[]> {
  const horizonEnd = addDays(now, settings.maxDaysAhead + 1);
  const [bookings, blackouts, demos] = await Promise.all([
    db
      .select({
        startsAt: BookingsTable.startsAt,
        endsAt: BookingsTable.endsAt,
      })
      .from(BookingsTable)
      .where(
        and(
          eq(BookingsTable.status, "confirmed"),
          gte(BookingsTable.endsAt, now),
          lte(BookingsTable.startsAt, horizonEnd),
        ),
      ),
    db
      .select({
        startsAt: BookingBlackoutsTable.startsAt,
        endsAt: BookingBlackoutsTable.endsAt,
      })
      .from(BookingBlackoutsTable)
      .where(
        and(
          gte(BookingBlackoutsTable.endsAt, now),
          lte(BookingBlackoutsTable.startsAt, horizonEnd),
        ),
      ),
    getScheduledDemos(db, now, horizonEnd),
  ]);
  return [
    ...bookings,
    ...blackouts,
    ...demos.map(({ startsAt, endsAt }) => ({ startsAt, endsAt })),
  ];
}
