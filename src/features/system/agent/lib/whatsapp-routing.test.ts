import { describe, expect, test } from "vitest";

import {
  agentOnWhatsAppMode,
  hermesPayload,
  isB2olakCodeRequest,
  isOwnerSender,
  normaliseWhatsAppNumber,
  routeWhatsAppInbound,
  shouldForwardToHermes,
} from "./whatsapp-routing";

const OWNER = "201123862218";
const CUSTOMER = "201000000001";

describe("routeWhatsAppInbound", () => {
  const base = {
    inserted: true,
    fromOwner: false,
    conversationOwner: "ai" as const,
    agentOnWhatsApp: true,
  };

  test("a customer goes to the in-app agent", () => {
    expect(routeWhatsAppInbound(base)).toBe("agent");
  });

  test("the owner's own number goes to Hermes, never the agent", () => {
    expect(routeWhatsAppInbound({ ...base, fromOwner: true })).toBe("hermes");
  });

  test("a human takeover stops both the agent and Hermes", () => {
    expect(routeWhatsAppInbound({ ...base, conversationOwner: "human" })).toBe(
      "none",
    );
    expect(
      routeWhatsAppInbound({
        ...base,
        fromOwner: true,
        conversationOwner: "human",
      }),
    ).toBe("none");
  });

  test("with the agent switched off, customers go to Hermes as before", () => {
    expect(routeWhatsAppInbound({ ...base, agentOnWhatsApp: false })).toBe(
      "hermes",
    );
    expect(
      routeWhatsAppInbound({
        ...base,
        agentOnWhatsApp: false,
        conversationOwner: "human",
      }),
    ).toBe("none");
  });

  test("a Meta retry of a stored message goes nowhere", () => {
    expect(routeWhatsAppInbound({ ...base, inserted: false })).toBe("none");
    expect(
      routeWhatsAppInbound({ ...base, inserted: false, fromOwner: true }),
    ).toBe("none");
  });
});

describe("isOwnerSender", () => {
  test("matches the owner's number in any common format", () => {
    expect(isOwnerSender(OWNER, "201123862218")).toBe(true);
    expect(isOwnerSender(OWNER, "+20 112 386 2218")).toBe(true);
    expect(isOwnerSender(OWNER, "0020-1123862218")).toBe(true);
  });

  test("another sender is a customer", () => {
    expect(isOwnerSender(CUSTOMER, OWNER)).toBe(false);
  });

  test("the same last ten digits from another country is not the owner", () => {
    expect(isOwnerSender("961123862218", OWNER)).toBe(false);
    expect(isOwnerSender("1123862218", OWNER)).toBe(false);
  });

  test("no configured owner number means nobody is the owner", () => {
    expect(isOwnerSender(OWNER, undefined)).toBe(false);
    expect(isOwnerSender(OWNER, null)).toBe(false);
    expect(isOwnerSender(OWNER, "")).toBe(false);
    expect(isOwnerSender("", "12")).toBe(false);
    expect(isOwnerSender(OWNER, "01123862218")).toBe(false);
  });
});

describe("normaliseWhatsAppNumber", () => {
  test("strips +, a leading 00, spaces and dashes", () => {
    expect(normaliseWhatsAppNumber("+20 112 386 2218")).toBe(OWNER);
    expect(normaliseWhatsAppNumber("0020-112-386-2218")).toBe(OWNER);
    expect(normaliseWhatsAppNumber(OWNER)).toBe(OWNER);
  });

  test("a local or too-short number is treated as unset", () => {
    expect(normaliseWhatsAppNumber("01123862218")).toBeNull();
    expect(normaliseWhatsAppNumber("0112 386 2218")).toBeNull();
    expect(normaliseWhatsAppNumber("12345")).toBeNull();
    expect(normaliseWhatsAppNumber("")).toBeNull();
    expect(normaliseWhatsAppNumber(undefined)).toBeNull();
  });
});

describe("agentOnWhatsAppMode", () => {
  test("on with an owner number: the agent answers customers", () => {
    expect(agentOnWhatsAppMode(true, OWNER)).toEqual({
      agentOnWhatsApp: true,
      warning: null,
    });
  });

  test("on without a usable owner number: legacy Hermes mode, with a warning", () => {
    for (const owner of [null, undefined, "", "01123862218"]) {
      expect(agentOnWhatsAppMode(true, owner)).toEqual({
        agentOnWhatsApp: false,
        warning: "owner_number_missing",
      });
    }
  });

  test("off: legacy mode, nothing to warn about", () => {
    expect(agentOnWhatsAppMode(false, null)).toEqual({
      agentOnWhatsApp: false,
      warning: null,
    });
  });

  test("with the fallback, the owner's messages still reach Hermes", () => {
    const { agentOnWhatsApp } = agentOnWhatsAppMode(true, null);
    expect(
      routeWhatsAppInbound({
        inserted: true,
        fromOwner: isOwnerSender(OWNER, null),
        conversationOwner: "ai",
        agentOnWhatsApp,
      }),
    ).toBe("hermes");
  });
});

describe("shouldForwardToHermes", () => {
  test("forwards when a message is routed to Hermes", () => {
    expect(
      shouldForwardToHermes({ routes: ["agent", "hermes"], statusCount: 0 }),
    ).toBe(true);
  });

  test("does not forward customer-only or receipt-only deliveries", () => {
    expect(shouldForwardToHermes({ routes: ["agent"], statusCount: 0 })).toBe(
      false,
    );
    expect(shouldForwardToHermes({ routes: ["none"], statusCount: 0 })).toBe(
      false,
    );
    expect(shouldForwardToHermes({ routes: [], statusCount: 2 })).toBe(false);
  });

  test("an unrecognised delivery is still forwarded, as before", () => {
    expect(shouldForwardToHermes({ routes: [], statusCount: 0 })).toBe(true);
  });
});

function delivery(
  messages: { id: string; from: string }[],
  extra: Record<string, unknown> = {},
) {
  return {
    object: "whatsapp_business_account",
    entry: [
      {
        id: "waba",
        changes: [
          {
            field: "messages",
            value: {
              messaging_product: "whatsapp",
              metadata: { phone_number_id: "pnid" },
              contacts: messages.map((m) => ({
                wa_id: m.from,
                profile: { name: m.from === OWNER ? "Owner" : "Customer" },
              })),
              messages: messages.map((m) => ({
                ...m,
                type: "text",
                text: { body: `hello from ${m.from}` },
              })),
              ...extra,
            },
          },
        ],
      },
    ],
  };
}

describe("hermesPayload", () => {
  test("an owner-only delivery is forwarded unchanged (same object)", () => {
    const payload = delivery([{ id: "wamid.1", from: OWNER }]);
    expect(hermesPayload(payload, new Set(["wamid.1"]))).toBe(payload);
  });

  test("a customer's message in the owner's delivery is cut out", () => {
    const payload = delivery([
      { id: "wamid.1", from: OWNER },
      { id: "wamid.2", from: CUSTOMER },
    ]);
    const forwarded = hermesPayload(payload, new Set(["wamid.1"]));
    const text = JSON.stringify(forwarded);
    expect(text).toContain("wamid.1");
    expect(text).not.toContain("wamid.2");
    expect(text).not.toContain(CUSTOMER);
    expect(text).toContain("phone_number_id");
    // The stored original is not mutated.
    expect(JSON.stringify(payload)).toContain("wamid.2");
  });

  test("receipts are dropped from a filtered copy", () => {
    const payload = delivery([{ id: "wamid.1", from: OWNER }], {
      statuses: [{ id: "wamid.out", status: "read" }],
    });
    const text = JSON.stringify(hermesPayload(payload, new Set(["wamid.1"])));
    expect(text).toContain("wamid.1");
    expect(text).not.toContain("wamid.out");
  });

  test("a change with nothing for Hermes is removed", () => {
    const payload = delivery([{ id: "wamid.2", from: CUSTOMER }]);
    const forwarded = hermesPayload(payload, new Set()) as {
      entry: { changes: unknown[] }[];
    };
    expect(forwarded.entry[0].changes).toEqual([]);
  });

  test("an unknown shape is passed through", () => {
    expect(hermesPayload("x", new Set())).toBe("x");
    const odd = { object: "page", entry: "nope" };
    expect(hermesPayload(odd, new Set())).toBe(odd);
  });
});

describe("b2olak code requests", () => {
  const base = {
    inserted: true,
    fromOwner: false,
    conversationOwner: "ai" as const,
    agentOnWhatsApp: true,
  };

  test("go to b2olak, even in a human-owned chat", () => {
    expect(routeWhatsAppInbound({ ...base, b2olakCode: true })).toBe("b2olak");
    expect(
      routeWhatsAppInbound({
        ...base,
        conversationOwner: "human",
        b2olakCode: true,
      }),
    ).toBe("b2olak");
  });

  test("a Meta retry still goes nowhere", () => {
    expect(
      routeWhatsAppInbound({ ...base, inserted: false, b2olakCode: true }),
    ).toBe("none");
  });

  test("match the prefilled phrases only", () => {
    expect(isB2olakCodeRequest("كود بقولك")).toBe(true);
    expect(isB2olakCodeRequest("  B2OLAK  code")).toBe(true);
    expect(isB2olakCodeRequest("كُود بقولك")).toBe(true);
    expect(isB2olakCodeRequest("what is b2olak code?")).toBe(false);
    expect(isB2olakCodeRequest("عايز كود خصم")).toBe(false);
  });
});
