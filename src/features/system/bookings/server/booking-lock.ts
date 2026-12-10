import "server-only";

import { sql } from "drizzle-orm";

import type { Executor } from "@/features/system/sales/server/recompute";

const BOOKING_WRITE_LOCK_KEY = "gateling:booking-bot-writes";

/**
 * Serialises every write that takes a consultation slot: the booking agent's
 * `bookConsultation` / `requestCustomTime` and the website's `bookings.book`.
 * Two simultaneous bookings of one time would otherwise both pass the "is it
 * open?" check and both insert; with the lock the second waits, then sees the
 * first as busy time and is refused. Transaction-scoped, so it releases itself
 * on commit or rollback. One key, defined only here.
 */
export async function lockBookingWrites(tx: Executor): Promise<void> {
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${BOOKING_WRITE_LOCK_KEY}, 0))`,
  );
}
