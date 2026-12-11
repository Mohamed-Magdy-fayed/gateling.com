import { afterEach, describe, expect, test, vi } from "vitest";

const env = vi.hoisted(() => ({
  WHATSAPP_ACCESS_TOKEN: "test-token" as string | undefined,
  WHATSAPP_PHONE_NUMBER_ID: "123456" as string | undefined,
}));
vi.mock("@/env/server", () => ({ env }));

import {
  describeSendFailure,
  isCloudApiConfigured,
  sendWhatsAppText,
  WHATSAPP_REENGAGEMENT_ERROR,
} from "./cloud-api";

function respond(status: number, body: unknown) {
  return vi.fn(
    async () =>
      new Response(JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json" },
      }),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  env.WHATSAPP_ACCESS_TOKEN = "test-token";
});

describe("sendWhatsAppText", () => {
  test("posts a text message to the configured number id and returns the wamid", async () => {
    const fetchMock = respond(200, { messages: [{ id: "wamid.OUT" }] });
    vi.stubGlobal("fetch", fetchMock);

    const result = await sendWhatsAppText("201000000001", "Hello");

    expect(result).toEqual({ ok: true, messageId: "wamid.OUT" });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toContain("/123456/messages");
    expect(JSON.parse(String(init.body))).toMatchObject({
      to: "201000000001",
      type: "text",
      text: { body: "Hello" },
    });
  });

  test("outside the 24-hour window the Meta code 131047 comes back, not a throw", async () => {
    vi.stubGlobal(
      "fetch",
      respond(400, {
        error: { message: "Re-engagement message", code: 131047 },
      }),
    );
    const result = await sendWhatsAppText("201000000001", "Hello");
    expect(result).toEqual({
      ok: false,
      error: "Re-engagement message",
      code: WHATSAPP_REENGAGEMENT_ERROR,
    });
    if (!result.ok) {
      expect(describeSendFailure(result)).toBe(
        "131047: Re-engagement message",
      );
    }
  });

  test("an error without a code keeps the message only", async () => {
    vi.stubGlobal("fetch", respond(500, {}));
    const result = await sendWhatsAppText("201000000001", "Hello");
    expect(result).toEqual({ ok: false, error: "HTTP 500" });
    if (!result.ok) expect(describeSendFailure(result)).toBe("HTTP 500");
  });

  test("a network failure is a failed result", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("socket hang up");
      }),
    );
    expect(await sendWhatsAppText("201000000001", "Hello")).toEqual({
      ok: false,
      error: "socket hang up",
    });
  });

  test("without credentials nothing is sent", async () => {
    env.WHATSAPP_ACCESS_TOKEN = undefined;
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    expect(isCloudApiConfigured()).toBe(false);
    const result = await sendWhatsAppText("201000000001", "Hello");
    expect(result.ok).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
