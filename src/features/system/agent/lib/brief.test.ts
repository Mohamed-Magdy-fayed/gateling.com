import { describe, expect, test, vi } from "vitest";

vi.mock("@/features/system/bookings/lib/format", () => ({
  escapeHtml: (value: string) =>
    value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`),
}));

import {
  type BriefDelivery,
  type BriefDeliveryDeps,
  briefActionSchema,
  briefOutcome,
  buildBriefEmail,
  deliverBrief,
  formatBrief,
} from "./brief";

const validAction = {
  type: "brief",
  brief: {
    customer: { name: " Dina ", business: "Smile Clinic", contact: "+2010" },
    business_context: "Dental clinic, two branches.",
    problem: "We lose about 10 bookings a week.",
    current_process: "A notebook.",
    users: "Receptionists.",
    first_version: "Online booking.",
    full_vision: "Patient app.",
    success_measure: "Fewer misses.",
    constraints: "Before Ramadan.",
    decision_maker: "The owner.",
    simpler_alternative_noted: "No.",
    open_questions: ["Which branches?"],
    suggested_next_step: "Free call.",
  },
  qualification: {
    verdict: "strong",
    reasons: ["Named cost", "Clear first version"],
    missing_info: [],
    confidence: "high",
  },
};

describe("briefActionSchema", () => {
  test("accepts a full brief, trims text and drops the model's contact", () => {
    const parsed = briefActionSchema.parse(validAction);
    expect(parsed.brief.customer).toEqual({
      name: "Dina",
      business: "Smile Clinic",
    });
    expect(parsed.qualification.verdict).toBe("strong");
  });

  test("accepts a minimal brief; missing text becomes empty", () => {
    const parsed = briefActionSchema.parse({
      type: "brief",
      brief: { problem: "Orders get lost." },
      qualification: { verdict: "needs_work", reasons: ["Unclear scope"] },
    });
    expect(parsed.brief.users).toBe("");
    expect(parsed.brief.open_questions).toEqual([]);
    expect(parsed.brief.customer).toEqual({ name: "", business: "" });
    expect(parsed.qualification.confidence).toBe("low");
  });

  test.each([
    ["no problem", { brief: { problem: "  " } }],
    ["an unknown verdict", { qualification: { verdict: "great" } }],
    ["no reasons", { qualification: { verdict: "strong", reasons: [] } }],
    ["a bad confidence", { qualification: { confidence: "sure" } }],
    ["a non-list open_questions", { brief: { open_questions: "x" } }],
    ["a non-string problem", { brief: { problem: 42 } }],
  ])("rejects %s", (_name, patch) => {
    const candidate = {
      ...validAction,
      brief: { ...validAction.brief, ...(patch as { brief?: object }).brief },
      qualification: {
        ...validAction.qualification,
        ...(patch as { qualification?: object }).qualification,
      },
    };
    expect(briefActionSchema.safeParse(candidate).success).toBe(false);
  });

  test("caps oversized text and lists instead of storing them whole", () => {
    const parsed = briefActionSchema.parse({
      ...validAction,
      brief: {
        ...validAction.brief,
        problem: "x".repeat(50_000),
        open_questions: Array.from({ length: 40 }, (_, i) => `q${i}`),
      },
      qualification: {
        ...validAction.qualification,
        reasons: ["a", "b", "c", "d", "e"],
      },
    });
    expect(parsed.brief.problem).toHaveLength(1500);
    expect(parsed.brief.open_questions).toHaveLength(8);
    expect(parsed.qualification.reasons).toEqual(["a", "b", "c"]);
  });

  test("strips control characters", () => {
    const parsed = briefActionSchema.parse({
      ...validAction,
      brief: { ...validAction.brief, problem: "bad\u0000 \u0007text" },
    });
    expect(parsed.brief.problem).toBe("bad text");
  });
});

const delivery = (): BriefDelivery => {
  const parsed = briefActionSchema.parse(validAction);
  return {
    conversationId: "conv-1",
    brief: parsed.brief,
    qualification: parsed.qualification,
    contact: {
      name: "Ahmed",
      business: "",
      phone: "+201123862218",
      channel: "whatsapp",
    },
  };
};

describe("formatting", () => {
  test("the text has the verdict, the brief and the thread's contact", () => {
    const text = formatBrief(delivery());
    expect(text).toContain("Verdict: strong (confidence: high)");
    expect(text).toContain("- Named cost");
    expect(text).toContain("Customer: Dina");
    expect(text).toContain("Business: Smile Clinic");
    expect(text).toContain("Contact: +201123862218");
    expect(text).toContain("Problem (their words): We lose about 10 bookings");
    expect(text).not.toContain("+2010");
  });

  test("the outcome names the verdict and business", () => {
    expect(briefOutcome(delivery())).toBe("Project brief (strong): Smile Clinic");
  });

  test("the email escapes the text and keeps the subject on one line", () => {
    const email = buildBriefEmail({
      leadId: "lead-1",
      outcome: "Project brief (strong): A\nB",
      notes: "<script>alert(1)</script>",
    });
    expect(email.subject).toBe("Project brief (strong): A B");
    expect(email.html).not.toContain("<script>");
    expect(email.html).toContain("lead-1");
  });
});

function deps(overrides: Partial<BriefDeliveryDeps> = {}) {
  const spies = {
    claim: vi.fn<BriefDeliveryDeps["claim"]>(async () => true),
    release: vi.fn<BriefDeliveryDeps["release"]>(async () => undefined),
    record: vi.fn<BriefDeliveryDeps["record"]>(async () => ({
      leadId: "lead-1",
      activityId: "act-1",
    })),
    notify: vi.fn<BriefDeliveryDeps["notify"]>(async () => undefined),
  };
  return {
    spies,
    deps: {
      ...spies,
      ...overrides,
      now: () => new Date("2026-12-11T10:00:00Z"),
    } satisfies BriefDeliveryDeps,
  };
}

describe("deliverBrief", () => {
  test("stores the formatted brief, then notifies the owner with ids and verdict", async () => {
    const { deps: d, spies } = deps();
    expect(await deliverBrief(delivery(), d)).toEqual({ delivered: true });
    expect(spies.record).toHaveBeenCalledOnce();
    const saved = spies.record.mock.calls[0][0];
    expect(saved.conversationId).toBe("conv-1");
    expect(saved.outcome).toBe("Project brief (strong): Smile Clinic");
    expect(saved.notes).toContain("Verdict: strong");
    expect(spies.notify).toHaveBeenCalledWith({
      leadId: "lead-1",
      activityId: "act-1",
      verdict: "strong",
    });
  });

  test("the second brief of the day is dropped without storing or emailing", async () => {
    const { deps: d, spies } = deps({ claim: vi.fn(async () => false) });
    expect(await deliverBrief(delivery(), d)).toEqual({ delivered: false });
    expect(spies.record).not.toHaveBeenCalled();
    expect(spies.notify).not.toHaveBeenCalled();
  });

  test("only the first of two deliveries on one guard goes through", async () => {
    const taken = new Set<string>();
    const claim = vi.fn(async (id: string) => {
      if (taken.has(id)) return false;
      taken.add(id);
      return true;
    });
    const { deps: d, spies } = deps({ claim });
    const first = await deliverBrief(delivery(), d);
    const second = await deliverBrief(delivery(), d);
    expect([first.delivered, second.delivered]).toEqual([true, false]);
    expect(spies.record).toHaveBeenCalledOnce();
  });

  test("a failed save gives the claim back and rethrows", async () => {
    const { deps: d, spies } = deps({
      record: vi.fn(async () => {
        throw new Error("db down");
      }),
    });
    await expect(deliverBrief(delivery(), d)).rejects.toThrow("db down");
    expect(spies.release).toHaveBeenCalledWith(
      "conv-1",
      new Date("2026-12-11T10:00:00Z"),
    );
    expect(spies.notify).not.toHaveBeenCalled();
  });
});
