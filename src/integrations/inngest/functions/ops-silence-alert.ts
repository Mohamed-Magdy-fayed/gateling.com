import { db } from "@/drizzle";
import { escapeHtml } from "@/features/system/bookings/lib/format";
import {
  findUnalertedSilentSources,
  recordSilenceAlert,
} from "@/features/system/ops/server/service";
import { sendMail } from "@/integrations/email";
import { inngest } from "../client";
import { getContactEmail } from "./booking-helpers";

/**
 * A pushing machine cannot say "I'm dead", and the monitor that sends the
 * WhatsApp alerts runs on that same machine. So when the PC (or its network)
 * goes silent, the site itself emails the owner once per silence episode.
 * Email only: the site holds no WhatsApp credentials by design.
 */
export const opsSilenceAlert = inngest.createFunction(
  { id: "ops-silence-alert", triggers: [{ cron: "*/5 * * * *" }] },
  async ({ step }) => {
    const silent = await step.run("find-silent-sources", async () =>
      (await findUnalertedSilentSources(db)).map((s) => ({
        ...s,
        lastReportAt: s.lastReportAt.toISOString(),
      })),
    );

    for (const source of silent) {
      await step.run(`email-${source.id}`, async () => {
        const name = escapeHtml(source.name);
        await sendMail({
          to: await getContactEmail(),
          subject: `${source.name} stopped reporting (${source.silentMinutes} min)`,
          html: `
            <h2>${name} is silent</h2>
            <p>No status report for ${source.silentMinutes} minutes
            (last one: ${escapeHtml(source.lastReportAt)}). WhatsApp alerts come from
            the same machine, so none will arrive until it is back.</p>
            <p>Check: is the PC on and awake, is the Hermes Monitor window open,
            is the internet up. Details and recovery steps:
            <a href="https://gateling.com/dashboard">dashboard</a>.</p>
            <p>You get one email per outage; another follows only after it reports and goes silent again.</p>
          `,
        });
      });
      await step.run(`record-${source.id}`, async () =>
        recordSilenceAlert(db, {
          ...source,
          lastReportAt: new Date(source.lastReportAt),
        }),
      );
    }
    return { alerted: silent.length };
  },
);
