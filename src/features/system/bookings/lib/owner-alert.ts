import { DEFAULT_BUSINESS_TIMEZONE } from "@/features/system/settings/lib/system-settings-registry";

import {
  type AgentBookingSource,
  agentSourceLabel,
  type ParsedClientDetails,
} from "./agent-booking";
import { escapeHtml } from "./format";

/**
 * The owner's alert for a consultation the customer agent booked, or a custom
 * time it recorded: an email and a short WhatsApp text. Pure, so the exact
 * wording is tested. Everything the client typed is escaped in the HTML.
 */

/** The owner thinks in Cairo time (the business timezone). */
export const ALERT_TIMEZONE = DEFAULT_BUSINESS_TIMEZONE;

export type OwnerAlertInput = {
  kind: "booked" | "custom_time";
  /** Null for custom-time events sent before the source was recorded. */
  source: AgentBookingSource | null;
  leadId: string;
  leadName: string;
  leadPhone: string | null;
  details: ParsedClientDetails;
  /** The booked start (booked only). */
  startsAt: Date | null;
  /** When the agent recorded it. */
  recordedAt: Date;
  baseUrl: string;
};

export type OwnerAlert = {
  subject: string;
  html: string;
  whatsappText: string;
};

export function formatCairoTime(date: Date): string {
  const formatted = new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: ALERT_TIMEZONE,
  }).format(date);
  return `${formatted} (Cairo time)`;
}

function trimLine(value: string, max: number): string {
  const line = value.replace(/\s+/g, " ").trim();
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}

export function buildOwnerAlert(input: OwnerAlertInput): OwnerAlert {
  const name = input.details.name ?? input.leadName;
  const phone = input.details.whatsappPhone ?? input.leadPhone ?? "Not given";
  const need = input.details.need ?? "Not given";
  const via = input.source ? agentSourceLabel(input.source) : "the AI agent";
  const base = input.baseUrl.replace(/\/+$/, "");
  const leadUrl = `${base}/sales/leads/${encodeURIComponent(input.leadId)}`;
  const bookingsUrl = `${base}/bookings`;

  const when =
    input.kind === "booked" && input.startsAt
      ? formatCairoTime(input.startsAt)
      : (input.details.preferredTimes ?? "Not given");

  const subject =
    input.kind === "booked"
      ? `New consultation booked via ${via}: ${trimLine(name, 80)}, ${when}`
      : `Custom consultation time requested via ${via}: ${trimLine(name, 80)}`;

  const rows: [string, string][] = [
    ["Who", name],
    [input.kind === "booked" ? "When" : "Preferred times", when],
    ["Phone", phone],
    ["Need", need],
    ["Source", via],
    ["Recorded", formatCairoTime(input.recordedAt)],
  ];
  const intro =
    input.kind === "booked"
      ? "The AI agent booked a free 30-minute consultation. It is confirmed and on the Call Bookings page."
      : "A client asked the AI agent for a time outside the offered slots. Nothing was booked: reply to them on WhatsApp.";

  const heading =
    input.kind === "booked"
      ? "New consultation booked"
      : "Custom consultation time request";

  const html = `
    <h2>${heading}</h2>
    <p>${intro}</p>
    <table cellpadding="4" style="border-collapse:collapse">
      ${rows
        .map(
          ([label, value]) =>
            `<tr><td valign="top"><strong>${label}</strong></td><td style="white-space:pre-wrap">${escapeHtml(value)}</td></tr>`,
        )
        .join("\n      ")}
    </table>
    <p><a href="${escapeHtml(leadUrl)}">Open the lead</a>${
      input.kind === "booked"
        ? ` · <a href="${escapeHtml(bookingsUrl)}">Call Bookings</a>`
        : ""
    }</p>
  `;

  const whatsappText = [
    input.kind === "booked"
      ? `New consultation booked (${via})`
      : `Custom time requested (${via})`,
    `Who: ${trimLine(name, 80)}`,
    `${input.kind === "booked" ? "When" : "Preferred"}: ${trimLine(when, 200)}`,
    `Phone: ${trimLine(phone, 40)}`,
    `Need: ${trimLine(need, 300)}`,
    leadUrl,
  ].join("\n");

  return { subject, html, whatsappText };
}
