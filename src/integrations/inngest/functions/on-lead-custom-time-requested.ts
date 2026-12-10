import { and, desc, eq } from "drizzle-orm";

import { db } from "@/drizzle";
import { LeadActivitiesTable, LeadsTable } from "@/drizzle/schema";
import { escapeHtml } from "@/features/system/bookings/lib/format";
import { sendMail } from "@/integrations/email";
import { inngest, leadCustomTimeRequestedEvent } from "../client";
import { getContactEmail } from "./booking-helpers";

/**
 * A client asked, through the booking agent, for a consultation time outside
 * the offered slots. Nothing is booked: email the owner the details (text the
 * client typed, so it is escaped) so they can answer on WhatsApp.
 */
export const onLeadCustomTimeRequested = inngest.createFunction(
  {
    id: "on-lead-custom-time-requested",
    triggers: [leadCustomTimeRequestedEvent],
  },
  async ({ event }) => {
    const [row] = await db
      .select({
        leadId: LeadsTable.id,
        name: LeadsTable.name,
        notes: LeadActivitiesTable.notes,
      })
      .from(LeadActivitiesTable)
      .innerJoin(LeadsTable, eq(LeadsTable.id, LeadActivitiesTable.leadId))
      .where(
        and(
          eq(LeadActivitiesTable.id, event.data.activityId),
          eq(LeadActivitiesTable.leadId, event.data.leadId),
        ),
      )
      .orderBy(desc(LeadActivitiesTable.createdAt))
      .limit(1);
    if (!row) return { skipped: true };

    await sendMail({
      to: await getContactEmail(),
      subject: `Custom consultation time requested: ${escapeHtml(row.name)}`,
      html: `
        <h2>Custom consultation time request</h2>
        <p>A client asked for a time outside the offered slots. Nothing was booked.</p>
        <pre style="white-space:pre-wrap;font-family:inherit">${escapeHtml(row.notes ?? "")}</pre>
        <p>Reply to them on WhatsApp; the request is on their lead timeline in
        <a href="https://gateling.com/sales/leads/${encodeURIComponent(row.leadId)}">sales</a>.</p>
      `,
    });
    return { notified: true };
  },
);
