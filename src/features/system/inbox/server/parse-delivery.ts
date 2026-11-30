import { z } from "zod";

/** WhatsApp Cloud API webhook shape, only the parts the inbox reads. */
const messageSchema = z.object({
  from: z.string(),
  id: z.string(),
  timestamp: z.string().optional(),
  type: z.string(),
  text: z.object({ body: z.string() }).optional(),
  button: z.object({ text: z.string() }).optional(),
  interactive: z
    .object({
      button_reply: z.object({ title: z.string() }).optional(),
      list_reply: z.object({ title: z.string() }).optional(),
    })
    .optional(),
});

const statusSchema = z.object({
  id: z.string(),
  status: z.enum(["sent", "delivered", "read", "failed"]),
  errors: z.array(z.object({ title: z.string().optional() })).optional(),
});

const valueSchema = z.object({
  messages: z.array(messageSchema).optional(),
  statuses: z.array(statusSchema).optional(),
  contacts: z
    .array(
      z.object({
        wa_id: z.string(),
        profile: z.object({ name: z.string().optional() }).optional(),
      }),
    )
    .optional(),
});

const deliverySchema = z.object({
  object: z.string(),
  entry: z.array(
    z.object({
      changes: z.array(z.object({ field: z.string(), value: z.unknown() })),
    }),
  ),
});

export type ParsedInbound = {
  waId: string;
  waMessageId: string;
  contactName: string | null;
  body: string;
  sentAt: Date;
};

export type ParsedStatus = {
  waMessageId: string;
  status: "sent" | "delivered" | "read" | "failed";
  error: string | null;
};

export type ParsedDelivery = {
  inbound: ParsedInbound[];
  statuses: ParsedStatus[];
};

function messageBody(m: z.infer<typeof messageSchema>): string {
  return (
    m.text?.body ??
    m.button?.text ??
    m.interactive?.button_reply?.title ??
    m.interactive?.list_reply?.title ??
    `[${m.type}]`
  );
}

/** Pull customer messages and delivery receipts out of a stored Meta delivery. Unknown shapes yield nothing. */
export function parseWhatsAppDelivery(payload: unknown): ParsedDelivery {
  const out: ParsedDelivery = { inbound: [], statuses: [] };
  const delivery = deliverySchema.safeParse(payload);
  if (!delivery.success || delivery.data.object !== "whatsapp_business_account")
    return out;

  for (const entry of delivery.data.entry) {
    for (const change of entry.changes) {
      if (change.field !== "messages") continue;
      const value = valueSchema.safeParse(change.value);
      if (!value.success) continue;
      const names = new Map(
        (value.data.contacts ?? []).map((c) => [
          c.wa_id,
          c.profile?.name ?? null,
        ]),
      );
      for (const m of value.data.messages ?? []) {
        const seconds = Number(m.timestamp);
        out.inbound.push({
          waId: m.from,
          waMessageId: m.id,
          contactName: names.get(m.from) ?? null,
          body: messageBody(m),
          sentAt: Number.isFinite(seconds)
            ? new Date(seconds * 1000)
            : new Date(),
        });
      }
      for (const s of value.data.statuses ?? []) {
        out.statuses.push({
          waMessageId: s.id,
          status: s.status,
          error: s.errors?.[0]?.title ?? null,
        });
      }
    }
  }
  return out;
}
