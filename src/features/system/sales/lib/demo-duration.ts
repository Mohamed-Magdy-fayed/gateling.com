/**
 * How long a scheduled demo lasts. Pure constants, kept out of
 * `sales/server/meeting.ts` (which is server-only) so the availability maths
 * can use them too.
 */

/** A sales demo booked from the pipeline (`bookDemo`, `setYes`). */
export const DEMO_DURATION_MINUTES = 45;

/** A consultation the WhatsApp booking bot books. */
export const BOT_CONSULTATION_MINUTES = 30;
