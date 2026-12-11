import { z } from "zod";

import { escapeHtml } from "@/features/system/bookings/lib/format";

/**
 * The project brief the customer agent writes after a discovery interview,
 * and the internal verdict that goes with it. The model produces it as the
 * `brief` action; everything here is untrusted text, so every string is
 * stripped of control characters, trimmed and cut to a cap. The customer's
 * contact is never part of the model's output: the caller adds it from the
 * conversation.
 *
 * The verdict is for the Gateling team only. It is stored and emailed, and
 * never sent to the customer.
 */

const CONTROL_CHARS = /[^\P{Cc}\n\t]/gu;

function cleanText(value: unknown, max: number): unknown {
  if (value === null || value === undefined) return "";
  if (typeof value !== "string") return value;
  return value.replace(CONTROL_CHARS, "").trim().slice(0, max).trim();
}

/** A trimmed string cut to `max` characters; missing or null becomes "". */
const text = (max: number) =>
  z.preprocess((value) => cleanText(value, max), z.string().max(max));

/** A trimmed string with at least one character. */
const requiredText = (max: number) =>
  z.preprocess((value) => cleanText(value, max), z.string().min(1).max(max));

/** A list of at most `maxItems` non-empty strings, each cut to `maxChars`. */
const list = (maxItems: number, maxChars: number, min = 0) =>
  z.preprocess(
    (value) => {
      if (value === null || value === undefined) return [];
      if (!Array.isArray(value)) return value;
      return value
        .map((item) => cleanText(item, maxChars))
        .filter((item) => typeof item !== "string" || item.length > 0)
        .slice(0, maxItems);
    },
    z.array(z.string().max(maxChars)).min(min).max(maxItems),
  );

const lowercase = (value: unknown) =>
  typeof value === "string" ? value.trim().toLowerCase() : value;

export const VERDICTS = ["strong", "needs_work", "not_a_fit"] as const;
export type Verdict = (typeof VERDICTS)[number];

export const briefSchema = z.object({
  customer: z.preprocess(
    (value) => value ?? {},
    z.object({ name: text(120), business: text(160) }),
  ),
  business_context: text(1200),
  problem: requiredText(1500),
  current_process: text(1200),
  users: text(1000),
  first_version: text(1200),
  full_vision: text(1200),
  success_measure: text(800),
  constraints: text(1000),
  decision_maker: text(300),
  simpler_alternative_noted: text(500),
  open_questions: list(8, 300),
  suggested_next_step: text(600),
});
export type Brief = z.infer<typeof briefSchema>;

export const qualificationSchema = z.object({
  verdict: z.preprocess(lowercase, z.enum(VERDICTS)),
  reasons: list(3, 300, 1),
  missing_info: list(8, 250),
  confidence: z.preprocess(
    (value) => lowercase(value ?? "low"),
    z.enum(["low", "medium", "high"]),
  ),
});
export type Qualification = z.infer<typeof qualificationSchema>;

/** The whole `brief` action, strictly validated. */
export const briefActionSchema = z.object({
  type: z.literal("brief"),
  brief: briefSchema,
  qualification: qualificationSchema,
});
export type BriefAction = z.infer<typeof briefActionSchema>;

/** Who the brief is about; `phone` comes from the conversation, never the model. */
export type BriefContact = {
  name: string;
  business: string;
  phone: string | null;
  channel: "whatsapp" | "web";
};

export type BriefDelivery = {
  conversationId: string;
  brief: Brief;
  qualification: Qualification;
  contact: BriefContact;
};

const SOURCE = { whatsapp: "WhatsApp", web: "Website chat" } as const;

function section(title: string, value: string): string[] {
  return value ? [`${title}: ${value}`] : [];
}

function bullets(title: string, items: string[]): string[] {
  return items.length > 0
    ? [`${title}:`, ...items.map((item) => `- ${item}`)]
    : [];
}

/** The plain-text brief stored on the lead timeline and emailed to the owner. */
export function formatBrief(delivery: BriefDelivery): string {
  const { brief, qualification, contact } = delivery;
  const name = brief.customer.name || contact.name;
  const business = brief.customer.business || contact.business;
  return [
    `Verdict: ${qualification.verdict} (confidence: ${qualification.confidence})`,
    ...bullets("Why", qualification.reasons),
    ...bullets("Missing", qualification.missing_info),
    "",
    "PROJECT BRIEF (written by the site agent after a discovery chat)",
    `Source: ${SOURCE[contact.channel]}`,
    `Customer: ${name || "Not provided"}`,
    `Business: ${business || "Not provided"}`,
    `Contact: ${contact.phone ?? "Not provided"}`,
    "",
    ...section("Business context", brief.business_context),
    ...section("Problem (their words)", brief.problem),
    ...section("Handled today", brief.current_process),
    ...section("Users", brief.users),
    ...section("First version", brief.first_version),
    ...section("Full vision", brief.full_vision),
    ...section("Success looks like", brief.success_measure),
    ...section("Constraints", brief.constraints),
    ...section("Decision maker", brief.decision_maker),
    ...section("Simpler option mentioned", brief.simpler_alternative_noted),
    ...bullets("Open questions", brief.open_questions),
    ...section("Suggested next step", brief.suggested_next_step),
  ].join("\n");
}

/** The activity outcome and the email subject: verdict and business. */
export function briefOutcome(delivery: BriefDelivery): string {
  const business =
    delivery.brief.customer.business ||
    delivery.contact.business ||
    delivery.brief.customer.name ||
    delivery.contact.name ||
    "Unknown";
  const oneLine = business.replace(/\s+/g, " ").slice(0, 80);
  return `Project brief (${delivery.qualification.verdict}): ${oneLine}`;
}

export type BriefDeliveryDeps = {
  /** True for the first brief of this conversation today; false for a repeat. */
  claim: (conversationId: string, now: Date) => Promise<boolean>;
  /** Gives the claim back when storing failed, so a retry can still deliver. */
  release: (conversationId: string, now: Date) => Promise<void>;
  /** Finds or creates the lead, appends the activity, links the conversation. */
  record: (input: {
    conversationId: string;
    contact: BriefContact;
    outcome: string;
    notes: string;
  }) => Promise<{ leadId: string; activityId: string }>;
  /** Asks Inngest to email the owner. Never throws. */
  notify: (event: {
    leadId: string;
    activityId: string;
    verdict: Verdict;
  }) => Promise<void>;
  now: () => Date;
};

export type BriefDeliveryResult = { delivered: boolean };

/**
 * Stores the brief where the owner works and emails them, once per
 * conversation per day. A repeat the same day is dropped without error.
 */
export async function deliverBrief(
  delivery: BriefDelivery,
  deps: BriefDeliveryDeps,
): Promise<BriefDeliveryResult> {
  const now = deps.now();
  if (!(await deps.claim(delivery.conversationId, now))) {
    return { delivered: false };
  }
  try {
    const saved = await deps.record({
      conversationId: delivery.conversationId,
      contact: delivery.contact,
      outcome: briefOutcome(delivery),
      notes: formatBrief(delivery),
    });
    await deps.notify({ ...saved, verdict: delivery.qualification.verdict });
    return { delivered: true };
  } catch (error) {
    await deps.release(delivery.conversationId, now).catch(() => undefined);
    throw error;
  }
}

/** The owner's email: the stored activity text, escaped, with a link to the lead. */
export function buildBriefEmail(input: {
  leadId: string;
  outcome: string | null;
  notes: string | null;
}): { subject: string; html: string } {
  const subject = (input.outcome ?? "Project brief")
    .replace(/[\r\n]+/g, " ")
    .slice(0, 200);
  return {
    subject,
    html: `
      <h2>${escapeHtml(subject)}</h2>
      <p>The site agent interviewed a visitor about a project. The verdict is internal and was not shown to the customer.</p>
      <pre style="white-space:pre-wrap;font-family:inherit">${escapeHtml(input.notes ?? "")}</pre>
      <p>The brief is on the lead timeline in
      <a href="https://gateling.com/sales/leads/${encodeURIComponent(input.leadId)}">sales</a>.</p>
    `,
  };
}
