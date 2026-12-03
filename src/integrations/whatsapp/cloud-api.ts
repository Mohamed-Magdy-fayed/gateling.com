import { env } from "@/env/server";

const GRAPH_VERSION = "v21.0";
const SEND_TIMEOUT_MS = 15_000;

export type CloudSendResult =
  | { ok: true; messageId: string }
  | { ok: false; error: string };

export function isCloudApiConfigured(): boolean {
  return Boolean(env.WHATSAPP_ACCESS_TOKEN && env.WHATSAPP_PHONE_NUMBER_ID);
}

function extractError(json: unknown, status: number): string {
  if (
    typeof json === "object" &&
    json !== null &&
    "error" in json &&
    typeof json.error === "object" &&
    json.error !== null &&
    "message" in json.error &&
    typeof json.error.message === "string"
  ) {
    return json.error.message;
  }
  return `HTTP ${status}`;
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
    if (!res.ok) return { ok: false, error: extractError(json, res.status) };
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
