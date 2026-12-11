import { afterEach, describe, expect, test, vi } from "vitest";

vi.mock("@/drizzle", () => ({ db: {} }));
vi.mock("@/env/server", () => ({ env: {} }));

import {
  type OwnerWhatsAppDeps,
  ownerWhatsAppDigits,
  sendOwnerWhatsApp,
} from "./owner-alert";

function deps(over: Partial<OwnerWhatsAppDeps> = {}): OwnerWhatsAppDeps {
  return {
    isConfigured: () => true,
    ownerNumber: () => "201123862218",
    send: vi.fn(async () => ({ ok: true as const, messageId: "wamid.X" })),
    ...over,
  };
}

const context = { leadId: "lead-1", activityId: "act-1" };

afterEach(() => vi.restoreAllMocks());

describe("ownerWhatsAppDigits", () => {
  test("normalises the configured number to Cloud API digits", () => {
    expect(ownerWhatsAppDigits("+20 112 386 2218")).toBe("201123862218");
    expect(ownerWhatsAppDigits("0020-1123862218")).toBe("201123862218");
    expect(ownerWhatsAppDigits("")).toBeNull();
    expect(ownerWhatsAppDigits(undefined)).toBeNull();
    expect(ownerWhatsAppDigits("12345")).toBeNull();
    // A local number never matches a wa_id, so it counts as unset.
    expect(ownerWhatsAppDigits("01123862218")).toBeNull();
  });
});

describe("sendOwnerWhatsApp", () => {
  test("sends the text to the owner's number", async () => {
    const d = deps();
    const result = await sendOwnerWhatsApp("New booking", context, d);
    expect(result).toEqual({ sent: true, code: "sent" });
    expect(d.send).toHaveBeenCalledWith("201123862218", "New booking");
  });

  test("outside Meta's 24-hour window (131047) it logs a code and does not throw", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const d = deps({
      send: vi.fn(async () => ({
        ok: false as const,
        error: "Re-engagement message",
        code: 131047,
      })),
    });
    const result = await sendOwnerWhatsApp("New booking", context, d);
    expect(result).toEqual({
      sent: false,
      code: "outside_window",
      metaCode: 131047,
    });
    expect(warn).toHaveBeenCalledWith("[owner-alert] whatsapp not sent", {
      ...context,
      code: "outside_window",
      metaCode: 131047,
    });
    // The log never carries the text or the number.
    expect(JSON.stringify(warn.mock.calls)).not.toContain("New booking");
    expect(JSON.stringify(warn.mock.calls)).not.toContain("201123862218");
  });

  test("any other failure, even a throw, is a code", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const failed = await sendOwnerWhatsApp(
      "x",
      context,
      deps({
        send: vi.fn(async () => ({ ok: false as const, error: "HTTP 500" })),
      }),
    );
    expect(failed).toEqual({ sent: false, code: "send_failed" });

    const threw = await sendOwnerWhatsApp(
      "x",
      context,
      deps({
        send: vi.fn(async () => {
          throw new Error("boom");
        }),
      }),
    );
    expect(threw).toEqual({ sent: false, code: "send_failed" });
  });

  test("nothing is sent without the Cloud API or an owner number", async () => {
    const send = vi.fn();
    expect(
      await sendOwnerWhatsApp(
        "x",
        context,
        deps({ isConfigured: () => false, send }),
      ),
    ).toEqual({ sent: false, code: "not_configured" });
    expect(
      await sendOwnerWhatsApp(
        "x",
        context,
        deps({ ownerNumber: () => null, send }),
      ),
    ).toEqual({ sent: false, code: "no_owner_number" });
    expect(send).not.toHaveBeenCalled();
  });
});
