import { describe, expect, it } from "vitest";

import { parseWhatsAppDelivery } from "./parse-delivery";

const wrap = (value: unknown) => ({
  object: "whatsapp_business_account",
  entry: [{ changes: [{ field: "messages", value }] }],
});

describe("parseWhatsAppDelivery", () => {
  it("extracts a text message with the contact name", () => {
    const out = parseWhatsAppDelivery(
      wrap({
        contacts: [{ wa_id: "201001112222", profile: { name: "Sara" } }],
        messages: [
          {
            from: "201001112222",
            id: "wamid.1",
            timestamp: "1764540000",
            type: "text",
            text: { body: "hello" },
          },
        ],
      }),
    );
    expect(out.inbound).toHaveLength(1);
    expect(out.inbound[0]).toMatchObject({
      waId: "201001112222",
      waMessageId: "wamid.1",
      contactName: "Sara",
      body: "hello",
    });
  });

  it("labels non-text messages by type", () => {
    const out = parseWhatsAppDelivery(
      wrap({ messages: [{ from: "2010", id: "wamid.2", type: "image" }] }),
    );
    expect(out.inbound[0]?.body).toBe("[image]");
  });

  it("extracts delivery receipts", () => {
    const out = parseWhatsAppDelivery(
      wrap({ statuses: [{ id: "wamid.3", status: "read" }] }),
    );
    expect(out.statuses).toEqual([
      { waMessageId: "wamid.3", status: "read", error: null },
    ]);
  });

  it("ignores other objects and malformed payloads", () => {
    expect(parseWhatsAppDelivery({ object: "page", entry: [] })).toEqual({
      inbound: [],
      statuses: [],
    });
    expect(parseWhatsAppDelivery("nope").inbound).toEqual([]);
  });
});
