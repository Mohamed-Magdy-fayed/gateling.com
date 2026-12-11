import {
  loadOwnerAlert,
  sendOwnerWhatsApp,
} from "@/features/system/bookings/server/owner-alert";
import { trySendMail } from "@/integrations/email";
import { inngest, leadConsultationBookedEvent } from "../client";
import { getContactEmail } from "./booking-helpers";

/**
 * The customer agent booked a consultation: email the owner (who, when in
 * Cairo time, phone, need, links), then try a WhatsApp text. Separate steps,
 * so a retried email never sends a second WhatsApp. Steps return codes only;
 * the client's details are read from the activity inside each step. A failed
 * email is reported as a code (`smtp_failed`, `email_failed`) and never stops
 * the WhatsApp attempt.
 */
export const onLeadConsultationBooked = inngest.createFunction(
  {
    id: "on-lead-consultation-booked",
    triggers: [leadConsultationBookedEvent],
  },
  async ({ event, step }) => {
    const input = { kind: "booked" as const, ...event.data };

    // The email never blocks the WhatsApp attempt: an SMTP failure comes
    // back as a code, and anything else that still fails after the step's
    // retries (the database, say) is caught here and recorded the same way.
    let email: { emailed: boolean; code?: string };
    try {
      const result = await step.run("email-owner", async () => {
        const alert = await loadOwnerAlert(input);
        if (!alert) return { skipped: "missing" as const };
        const sent = await trySendMail({
          to: await getContactEmail(),
          subject: alert.subject,
          html: alert.html,
        });
        return sent.ok
          ? { emailed: true as const }
          : { emailed: false as const, code: sent.code };
      });
      if ("skipped" in result) return result;
      email = result;
    } catch {
      // trySendMail already logged an SMTP failure inside the step.
      console.warn("[owner-alert] email step failed", {
        leadId: event.data.leadId,
        activityId: event.data.activityId,
        code: "email_failed",
      });
      email = { emailed: false, code: "email_failed" };
    }

    const whatsapp = await step.run("whatsapp-owner", async () => {
      const alert = await loadOwnerAlert(input);
      if (!alert) return { sent: false, code: "missing" };
      return sendOwnerWhatsApp(alert.whatsappText, {
        leadId: event.data.leadId,
        activityId: event.data.activityId,
      });
    });
    return { ...email, whatsapp: whatsapp.code };
  },
);
