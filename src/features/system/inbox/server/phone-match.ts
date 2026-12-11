import { type SQL, sql } from "drizzle-orm";

import { LeadsTable } from "@/drizzle/schema";
import { PHONE_MATCH_DIGITS } from "@/lib/phone";

/**
 * The one SQL rule for "this lead has this phone": leads store phones as typed
 * ("0112 386 2218", "+20 11 2386 2218"), so compare the last ten digits of the
 * WhatsApp number (falling back to the primary phone). Shared by the inbox and
 * the WhatsApp booking bot so both always agree on who a number belongs to.
 * `tail` comes from `phoneMatchTail`.
 */
export function leadPhoneTailMatches(tail: string): SQL {
  return sql`right(regexp_replace(coalesce(${LeadsTable.whatsappPhone}, ${LeadsTable.phone}, ''), '\\D', '', 'g'), ${PHONE_MATCH_DIGITS}) = ${tail}`;
}
