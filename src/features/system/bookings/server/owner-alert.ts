import "server-only";

import { and, eq } from "drizzle-orm";

import { db } from "@/drizzle";
import { LeadActivitiesTable, LeadsTable } from "@/drizzle/schema";
import { env } from "@/env/server";
import { normaliseWhatsAppNumber } from "@/features/system/agent/lib/whatsapp-routing";
import {
  type CloudSendResult,
  isCloudApiConfigured,
  sendWhatsAppText,
  WHATSAPP_REENGAGEMENT_ERROR,
} from "@/integrations/whatsapp/cloud-api";

import {
  type AgentBookingSource,
  parseClientDetails,
} from "../lib/agent-booking";
import { buildOwnerAlert, type OwnerAlert } from "../lib/owner-alert";

/**
 * Owner alerts for the customer agent's bookings and custom-time requests.
 * The Inngest jobs call these inside steps and return only the codes.
 */

/** Digits only, the form the Cloud API takes for `to` and the inbox stores as `wa_id`. */
export function ownerWhatsAppDigits(
  value: string | null | undefined,
): string | null {
  return normaliseWhatsAppNumber(value);
}

/** The owner's number from `OWNER_WHATSAPP_NUMBER`, as digits; null when unset. */
export function getOwnerWhatsAppNumber(): string | null {
  return ownerWhatsAppDigits(env.OWNER_WHATSAPP_NUMBER);
}

export type OwnerWhatsAppCode =
  | "sent"
  | "not_configured"
  | "no_owner_number"
  | "outside_window"
  | "send_failed";

export type OwnerWhatsAppResult = {
  sent: boolean;
  code: OwnerWhatsAppCode;
  /** Meta's numeric error code, when it gave one. */
  metaCode?: number;
};

export type OwnerWhatsAppDeps = {
  isConfigured: () => boolean;
  ownerNumber: () => string | null;
  send: (to: string, body: string) => Promise<CloudSendResult>;
};

export const ownerWhatsAppDeps: OwnerWhatsAppDeps = {
  isConfigured: isCloudApiConfigured,
  ownerNumber: getOwnerWhatsAppNumber,
  send: sendWhatsAppText,
};

/**
 * Best-effort WhatsApp text to the owner. Free-form messages only reach a
 * number that wrote to the business in the last 24 hours, so Meta's 131047
 * (and any other failure) is logged as a code and never thrown: the email is
 * the alert of record. A 131047 that Meta reports later, as a `failed`
 * status, matches no inbox row and is ignored.
 */
export async function sendOwnerWhatsApp(
  text: string,
  context: Record<string, string>,
  deps: OwnerWhatsAppDeps = ownerWhatsAppDeps,
): Promise<OwnerWhatsAppResult> {
  if (!deps.isConfigured()) return { sent: false, code: "not_configured" };
  const to = deps.ownerNumber();
  if (!to) return { sent: false, code: "no_owner_number" };

  let result: CloudSendResult;
  try {
    result = await deps.send(to, text);
  } catch {
    result = { ok: false, error: "Send threw" };
  }
  if (result.ok) return { sent: true, code: "sent" };

  const code: OwnerWhatsAppCode =
    result.code === WHATSAPP_REENGAGEMENT_ERROR
      ? "outside_window"
      : "send_failed";
  console.warn("[owner-alert] whatsapp not sent", {
    ...context,
    code,
    metaCode: result.code ?? null,
  });
  return result.code === undefined
    ? { sent: false, code }
    : { sent: false, code, metaCode: result.code };
}

/**
 * The alert for one agent booking (`booked`) or custom-time request, read
 * back from its lead activity. Null when the activity is gone.
 */
export async function loadOwnerAlert(input: {
  kind: "booked" | "custom_time";
  leadId: string;
  activityId: string;
  source: AgentBookingSource | null;
}): Promise<OwnerAlert | null> {
  const [row] = await db
    .select({
      leadName: LeadsTable.name,
      leadPhone: LeadsTable.phone,
      leadWhatsapp: LeadsTable.whatsappPhone,
      notes: LeadActivitiesTable.notes,
      nextActionAt: LeadActivitiesTable.nextActionAt,
      createdAt: LeadActivitiesTable.createdAt,
    })
    .from(LeadActivitiesTable)
    .innerJoin(LeadsTable, eq(LeadsTable.id, LeadActivitiesTable.leadId))
    .where(
      and(
        eq(LeadActivitiesTable.id, input.activityId),
        eq(LeadActivitiesTable.leadId, input.leadId),
      ),
    )
    .limit(1);
  if (!row) return null;

  return buildOwnerAlert({
    kind: input.kind,
    source: input.source,
    leadId: input.leadId,
    leadName: row.leadName,
    leadPhone: row.leadWhatsapp ?? row.leadPhone,
    details: parseClientDetails(row.notes),
    startsAt: input.kind === "booked" ? row.nextActionAt : null,
    recordedAt: row.createdAt,
    baseUrl: env.BASE_URL,
  });
}
