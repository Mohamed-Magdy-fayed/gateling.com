import "server-only";

import { sendMail as sendAuthMail } from "@/features/core/auth/nextjs/emails/mailer";

type SendMailInput = {
  to: string;
  subject: string;
  html: string;
  replyTo?: string;
};

export type MailResult = { ok: true } | { ok: false; code: "smtp_failed" };

/**
 * Send an email and report whether it went. Never throws: a failure is
 * logged (subject only) and returned as `smtp_failed`, so a caller that must
 * be honest about delivery (the owner alerts) can record it.
 */
export async function trySendMail(options: SendMailInput): Promise<MailResult> {
  try {
    await sendAuthMail({
      toEmail: options.to,
      subject: options.subject,
      html: options.html,
    });
    return { ok: true };
  } catch (error) {
    console.warn("[email] Failed to send:", options.subject, error);
    return { ok: false, code: "smtp_failed" };
  }
}

/**
 * Send an email. Used by Inngest background jobs.
 * Silently logs a warning when SMTP is not configured — never throws.
 */
export async function sendMail(options: SendMailInput): Promise<void> {
  await trySendMail(options);
}
