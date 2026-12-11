import { beforeEach, describe, expect, test, vi } from "vitest";

import { fakeStep, handlerOf } from "@/test/inngest-harness";

const mocks = vi.hoisted(() => ({
  loadOwnerAlert: vi.fn(),
  sendOwnerWhatsApp: vi.fn(),
  trySendMail: vi.fn(),
  getContactEmail: vi.fn(async () => "owner@example.com"),
}));

vi.mock("@/env/server", () => ({ env: {} }));
vi.mock("@/drizzle", () => ({ db: {} }));
vi.mock("@/features/system/bookings/server/owner-alert", () => ({
  loadOwnerAlert: mocks.loadOwnerAlert,
  sendOwnerWhatsApp: mocks.sendOwnerWhatsApp,
}));
vi.mock("@/integrations/email", () => ({ trySendMail: mocks.trySendMail }));
vi.mock("./booking-helpers", () => ({
  getContactEmail: mocks.getContactEmail,
}));

import { onLeadConsultationBooked } from "./on-lead-consultation-booked";
import { onLeadCustomTimeRequested } from "./on-lead-custom-time-requested";

const ALERT = { subject: "s", html: "<p>h</p>", whatsappText: "t" };
const event = {
  data: { leadId: "lead-1", activityId: "act-1", source: "ai_chat" },
};

beforeEach(() => {
  mocks.loadOwnerAlert.mockReset().mockResolvedValue(ALERT);
  mocks.sendOwnerWhatsApp
    .mockReset()
    .mockResolvedValue({ sent: true, code: "sent" });
  mocks.trySendMail.mockReset().mockResolvedValue({ ok: true });
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

describe.each([
  ["on-lead-consultation-booked", onLeadConsultationBooked],
  ["on-lead-custom-time-requested", onLeadCustomTimeRequested],
])("%s", (_name, fn) => {
  const handler = handlerOf(fn);

  test("emails, then texts the owner", async () => {
    const step = fakeStep();
    expect(await handler({ event, step })).toEqual({
      emailed: true,
      whatsapp: "sent",
    });
    expect(step.ids).toEqual(["email-owner", "whatsapp-owner"]);
  });

  test("an SMTP failure is reported honestly and WhatsApp is still tried", async () => {
    mocks.trySendMail.mockResolvedValue({ ok: false, code: "smtp_failed" });
    expect(await handler({ event, step: fakeStep() })).toEqual({
      emailed: false,
      code: "smtp_failed",
      whatsapp: "sent",
    });
    expect(mocks.sendOwnerWhatsApp).toHaveBeenCalledTimes(1);
  });

  test("an email step that fails for good does not stop WhatsApp", async () => {
    const step = fakeStep({ "email-owner": new Error("db down") });
    expect(await handler({ event, step })).toEqual({
      emailed: false,
      code: "email_failed",
      whatsapp: "sent",
    });
    expect(step.ids).toEqual(["email-owner", "whatsapp-owner"]);
  });

  test("a missing activity skips both", async () => {
    mocks.loadOwnerAlert.mockResolvedValue(null);
    expect(await handler({ event, step: fakeStep() })).toEqual({
      skipped: "missing",
    });
    expect(mocks.sendOwnerWhatsApp).not.toHaveBeenCalled();
  });
});
