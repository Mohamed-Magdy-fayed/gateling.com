import { env } from "@/env/server";

const GRAPH_VERSION = "v21.0";
const SEND_TIMEOUT_MS = 15_000;

export type CloudSendResult =
  | { ok: true; messageId: string }
  | {
      ok: false;
      error: string;
      /** Meta's numeric error code when the Graph API gave one (e.g. 131047: outside the 24-hour window). */
      code?: number;
    };

/** Meta's error for a free-form message to someone who has not written in the last 24 hours. */
export const WHATSAPP_REENGAGEMENT_ERROR = 131047;

export function isCloudApiConfigured(): boolean {
  return Boolean(env.WHATSAPP_ACCESS_TOKEN && env.WHATSAPP_PHONE_NUMBER_ID);
}

function extractError(
  json: unknown,
  status: number,
): { error: string; code?: number } {
  if (
    typeof json === "object" &&
    json !== null &&
    "error" in json &&
    typeof json.error === "object" &&
    json.error !== null
  ) {
    const details = json.error;
    const code =
      "code" in details && typeof details.code === "number"
        ? details.code
        : undefined;
    const message =
      "message" in details && typeof details.message === "string"
        ? details.message
        : `HTTP ${status}`;
    return code === undefined ? { error: message } : { error: message, code };
  }
  return { error: `HTTP ${status}` };
}

/** A failed send as one short line for logs and the inbox `error` column: `131047: Re-engagement message`. */
export function describeSendFailure(
  result: Extract<CloudSendResult, { ok: false }>,
): string {
  return result.code === undefined
    ? result.error
    : `${result.code}: ${result.error}`;
}

function extractMessageId(json: unknown): string | null {
  if (
    typeof json === "object" &&
    json !== null &&
    "messages" in json &&
    Array.isArray(json.messages)
  ) {
    const first: unknown = json.messages[0];
    if (
      typeof first === "object" &&
      first !== null &&
      "id" in first &&
      typeof first.id === "string"
    ) {
      return first.id;
    }
  }
  return null;
}

/** Send a free-form text message. Only allowed inside the 24h customer-service window. */
export async function sendWhatsAppText(
  to: string,
  body: string,
): Promise<CloudSendResult> {
  if (!env.WHATSAPP_ACCESS_TOKEN || !env.WHATSAPP_PHONE_NUMBER_ID) {
    return { ok: false, error: "WhatsApp Cloud API is not configured" };
  }
  try {
    const res = await fetch(
      `https://graph.facebook.com/${GRAPH_VERSION}/${env.WHATSAPP_PHONE_NUMBER_ID}/messages`,
      {
        method: "POST",
        headers: {
          authorization: `Bearer ${env.WHATSAPP_ACCESS_TOKEN}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to,
          type: "text",
          text: { body, preview_url: false },
        }),
        signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
      },
    );
    const json: unknown = await res.json().catch(() => null);
    if (!res.ok) return { ok: false, ...extractError(json, res.status) };
    const messageId = extractMessageId(json);
    return messageId
      ? { ok: true, messageId }
      : { ok: false, error: "No message id in response" };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Send failed",
    };
  }
}
