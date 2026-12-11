/**
 * How a consultation booked by the in-app customer agent is written to, and
 * read back from, the lead timeline. Pure (no database, no server-only), so
 * the bookings list, the owner alert and the booking service share one
 * definition of the format.
 *
 * An agent booking is a lead's `demo_scheduled` activity created by
 * `AGENT_ACTOR_ID`: that activity is what holds the slot (see `busy.ts`), so
 * the Call Bookings page reads it directly rather than keeping a copy in the
 * `bookings` table (see ADR-0013, addendum "AI bookings").
 */

/** `created_by` of every lead activity the customer agent writes. */
export const AGENT_ACTOR_ID = "system:site-agent";

/** Where an agent booking came from: the site chat widget or WhatsApp. */
export const agentBookingSourceValues = ["ai_chat", "whatsapp"] as const;
export type AgentBookingSource = (typeof agentBookingSourceValues)[number];

/** Where a row on the Call Bookings page came from. */
export type BookingSource = "form" | AgentBookingSource;

/**
 * The activity `outcome` an agent booking is written with, per source. The
 * activity log is append-only, so these strings are stable identifiers.
 */
export const AGENT_BOOKED_OUTCOME: Record<AgentBookingSource, string> = {
  ai_chat: "Consultation booked by the AI agent (site chat)",
  whatsapp: "Consultation booked by the AI agent (WhatsApp)",
};

/**
 * The outcome written before the source was recorded (production up to
 * 2026-12-11). Only the site chat could reach the agent then (WhatsApp went to
 * Hermes), so these rows are site-chat bookings.
 */
export const LEGACY_AGENT_BOOKED_OUTCOME =
  "Consultation booked by the WhatsApp booking bot";

export const AGENT_CUSTOM_TIME_OUTCOME: Record<AgentBookingSource, string> = {
  ai_chat: "Asked for a custom consultation time (AI agent, site chat)",
  whatsapp: "Asked for a custom consultation time (AI agent, WhatsApp)",
};

/**
 * `leads.source` for a lead the customer agent creates. `site_agent` is the
 * value the site agent's brief already writes; `whatsapp_bot` is the one the
 * WhatsApp booking bot always wrote. (`leads.source` is free text, not an
 * enum.)
 */
export const AGENT_LEAD_SOURCE: Record<AgentBookingSource, string> = {
  ai_chat: "site_agent",
  whatsapp: "whatsapp_bot",
};

/** The agent source for a conversation channel. */
export function agentSourceOfChannel(
  channel: "whatsapp" | "web",
): AgentBookingSource {
  return channel === "whatsapp" ? "whatsapp" : "ai_chat";
}

/** The source of an agent booking from its activity outcome. */
export function agentBookingSourceOf(
  outcome: string | null | undefined,
): AgentBookingSource {
  return outcome === AGENT_BOOKED_OUTCOME.whatsapp ? "whatsapp" : "ai_chat";
}

export function agentSourceLabel(source: AgentBookingSource): string {
  return source === "whatsapp" ? "WhatsApp" : "AI chat";
}

export type ClientDetails = {
  name: string;
  businessName: string;
  whatsappPhone: string;
  need: string;
};

/**
 * The activity notes: free lines first, then the client's details. `Need` is
 * last because it is the only field that may span lines.
 */
export function formatClientDetails(
  input: ClientDetails,
  extra: string[],
): string {
  return [
    ...extra,
    `Name: ${input.name}`,
    `Business: ${input.businessName}`,
    `WhatsApp: ${input.whatsappPhone}`,
    `Need: ${input.need}`,
  ].join("\n");
}

export type ParsedClientDetails = {
  name: string | null;
  whatsappPhone: string | null;
  need: string | null;
  preferredTimes: string | null;
};

function lineValue(lines: string[], label: string): string | null {
  const prefix = `${label}: `;
  const line = lines.find((entry) => entry.startsWith(prefix));
  const value = line?.slice(prefix.length).trim();
  return value ? value : null;
}

/** Reads back what `formatClientDetails` wrote; missing fields are null. */
export function parseClientDetails(
  notes: string | null | undefined,
): ParsedClientDetails {
  if (!notes) {
    return {
      name: null,
      whatsappPhone: null,
      need: null,
      preferredTimes: null,
    };
  }
  const needAt = notes.search(/(^|\n)Need: /);
  const head = needAt === -1 ? notes : notes.slice(0, needAt);
  const need =
    needAt === -1
      ? null
      : notes
          .slice(needAt)
          .replace(/^\n?Need: /, "")
          .trim() || null;
  const lines = head.split("\n");
  return {
    name: lineValue(lines, "Name"),
    whatsappPhone: lineValue(lines, "WhatsApp"),
    need,
    preferredTimes: lineValue(lines, "Preferred times"),
  };
}
