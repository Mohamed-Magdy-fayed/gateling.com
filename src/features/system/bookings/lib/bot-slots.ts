import { TZDate } from "@date-fns/tz";
import { addMinutes } from "date-fns";

import {
  BOT_CONSULTATION_MINUTES,
  DEMO_DURATION_MINUTES,
} from "@/features/system/sales/lib/demo-duration";

import type { BookingSettings } from "./settings";
import { type BusyInterval, computeAvailability } from "./slots";

/**
 * What the WhatsApp booking bot may see and book (see bot-service.ts).
 * Pure, so the cap and the busy rules are unit-tested without a database.
 */

/** The bot looks at most this many days ahead, whatever the website allows. */
export const BOT_MAX_DAYS = 14;

export type OfferedDay = {
  /** Business-timezone calendar date, YYYY-MM-DD */
  date: string;
  /** Slot starts as ISO strings with the business timezone's offset */
  slots: string[];
};

/**
 * A scheduled demo is busy for as long as it really lasts: its own length
 * when one was recorded (the bot's 30-minute consultations), otherwise the
 * 45-minute sales-demo default.
 */
export function demoBusyInterval(
  startsAt: Date,
  durationMinutes: number | null | undefined,
): BusyInterval {
  const minutes =
    durationMinutes != null && durationMinutes > 0
      ? durationMinutes
      : DEMO_DURATION_MINUTES;
  return { startsAt, endsAt: addMinutes(startsAt, minutes) };
}

/** The business window and notice rules, on the bot's own 30-minute grid. */
function botGrid(settings: BookingSettings): BookingSettings {
  return { ...settings, slotMinutes: BOT_CONSULTATION_MINUTES };
}

/** Business-timezone ISO with offset, e.g. `2026-12-14T19:00:00.000+02:00`. */
export function toBusinessIso(date: Date, timezone: string): string {
  return new TZDate(date.getTime(), timezone).toISOString();
}

/**
 * The open 30-minute slots the bot may be told about: at most `perDay` per
 * business-timezone day, the earliest first. Earliest (not spread) on
 * purpose: booking another slot never removes an offered one, so a slot the
 * client was shown stays valid until it is itself taken. Days with no open
 * slot are left out. `perDay` below 1 offers nothing.
 */
export function offeredSlots(
  settings: BookingSettings,
  busy: BusyInterval[],
  perDay: number,
  now: Date,
  days: number = BOT_MAX_DAYS,
): OfferedDay[] {
  const cap = Math.max(0, Math.floor(perDay));
  const horizon = Math.min(Math.max(1, Math.floor(days)), BOT_MAX_DAYS);
  return computeAvailability(botGrid(settings), busy, now)
    .slice(0, horizon)
    .map((day) => ({
      date: day.date,
      slots: day.slots
        .slice(0, cap)
        .map((iso) => toBusinessIso(new Date(iso), settings.timezone)),
    }))
    .filter((day) => day.slots.length > 0);
}

/**
 * True only when `startsAt` is one of the slots `offeredSlots` would return
 * right now (full 14-day horizon). This is the gate for booking: a time the
 * tool would not have shown is refused even if the calendar happens to be
 * free there.
 */
export function isOfferedSlot(
  startsAt: Date,
  settings: BookingSettings,
  busy: BusyInterval[],
  perDay: number,
  now: Date,
): boolean {
  const target = startsAt.getTime();
  return offeredSlots(settings, busy, perDay, now).some((day) =>
    day.slots.some((iso) => new Date(iso).getTime() === target),
  );
}
