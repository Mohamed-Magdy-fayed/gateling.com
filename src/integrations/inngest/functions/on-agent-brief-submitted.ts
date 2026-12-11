import { and, desc, eq } from "drizzle-orm";

import { db } from "@/drizzle";
import { LeadActivitiesTable } from "@/drizzle/schema";
import { buildBriefEmail } from "@/features/system/agent/lib/brief";
import { sendMail } from "@/integrations/email";
import { agentBriefSubmittedEvent, inngest } from "../client";
import { getContactEmail } from "./booking-helpers";

/**
 * The customer agent stored a project brief on a lead's timeline. Email the
 * owner the brief and the internal verdict. The text is read back from the
 * activity (it is what the visitor and the model wrote, so it is escaped in
 * the email) and never returned from the function.
 */
export const onAgentBriefSubmitted = inngest.createFunction(
  {
    id: "on-agent-brief-submitted",
    triggers: [agentBriefSubmittedEvent],
  },
  async ({ event }) => {
    const [row] = await db
      .select({
        outcome: LeadActivitiesTable.outcome,
        notes: LeadActivitiesTable.notes,
      })
      .from(LeadActivitiesTable)
      .where(
        and(
          eq(LeadActivitiesTable.id, event.data.activityId),
          eq(LeadActivitiesTable.leadId, event.data.leadId),
        ),
      )
      .orderBy(desc(LeadActivitiesTable.createdAt))
      .limit(1);
    if (!row) return { skipped: true };

    const { subject, html } = buildBriefEmail({
      leadId: event.data.leadId,
      ...row,
    });
    await sendMail({ to: await getContactEmail(), subject, html });
    return { notified: true };
  },
);
