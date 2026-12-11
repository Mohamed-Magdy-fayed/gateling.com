import { beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock("@/features/core/auth/nextjs/emails/mailer", () => ({
  sendMail: mocks.send,
}));

import { sendMail, trySendMail } from "./email";

const mail = { to: "owner@example.com", subject: "Booked", html: "<p>x</p>" };

beforeEach(() => {
  mocks.send.mockReset();
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

describe("trySendMail", () => {
  test("reports a sent email", async () => {
    mocks.send.mockResolvedValue(undefined);
    expect(await trySendMail(mail)).toEqual({ ok: true });
  });

  test("reports an SMTP failure instead of throwing", async () => {
    mocks.send.mockRejectedValue(new Error("SMTP down"));
    expect(await trySendMail(mail)).toEqual({ ok: false, code: "smtp_failed" });
  });
});

describe("sendMail", () => {
  test("still never throws, for the existing callers", async () => {
    mocks.send.mockRejectedValue(new Error("SMTP down"));
    await expect(sendMail(mail)).resolves.toBeUndefined();
  });
});
