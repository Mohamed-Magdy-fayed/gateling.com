import { beforeEach, describe, expect, test, vi } from "vitest";

const env = vi.hoisted(() => ({
  OPENROUTER_API_KEY: "sk-or-test-key" as string | undefined,
  OPENROUTER_MODEL: undefined as string | undefined,
  BASE_URL: "https://gateling.test",
}));
vi.mock("@/env/server", () => ({ env }));
vi.mock("@/drizzle", () => ({ db: {} }));
vi.mock("./brief-deps", () => ({ deliverBriefToOwner: vi.fn() }));
vi.mock("@/features/system/bookings/server/bot-service", () => {
  class BookingBotError extends Error {
    constructor(
      readonly code: string,
      message: string,
    ) {
      super(message);
      this.name = "BookingBotError";
    }
  }
  return {
    BookingBotError,
    bookConsultation: vi.fn(),
    listAvailableSlots: vi.fn(),
    requestCustomTime: vi.fn(),
  };
});

import type {
  BookConsultationInput,
  RequestCustomTimeInput,
} from "@/features/system/bookings/server/bot-schemas";
import {
  BookingBotError,
  type BookingBotErrorCode,
  type ListedSlots,
} from "@/features/system/bookings/server/bot-service";

import { BUSY } from "../lib/replies";
import { chatCompletion } from "./openrouter";
import { buildSystemPrompt } from "./prompt";
import {
  buildOffer,
  phoneFromMessages,
  resolveStartsAt,
  runAgentTurn,
  type Thread,
  type ThreadMessage,
  toChatHistory,
  type TurnDeps,
} from "./turn";

const NOW = new Date("2026-12-10T12:00:00Z");
const TZ = "Africa/Cairo";

const msg = (
  sender: ThreadMessage["sender"],
  body: string,
  minutesAgo = 1,
): ThreadMessage => ({
  sender,
  body,
  createdAt: new Date(NOW.getTime() - minutesAgo * 60_000),
});

function thread(
  messages: ThreadMessage[],
  conversation: Partial<Thread["conversation"]> = {},
): Thread {
  return {
    conversation: {
      id: "conv-1",
      channel: "whatsapp",
      waId: "201123862218",
      contactName: "Ahmed Ali",
      ...conversation,
    },
    messages,
  };
}

const slotDay = (date: string, times: string[]) => ({
  date,
  slots: times.map((t) => `${date}T${t}:00.000+02:00`),
});
const SLOTS: ListedSlots = {
  timezone: TZ,
  slotMinutes: 30,
  days: [
    slotDay("2026-12-13", ["19:00", "19:30", "20:00"]),
    slotDay("2026-12-14", ["19:00", "19:30", "20:00"]),
  ],
};

type FetchReply = { status?: number; body?: unknown };
const modelReply = (content: string): FetchReply => ({
  body: { model: "test/model:free", choices: [{ message: { content } }] },
});
const json = (reply: string, action: unknown = { type: "none" }) =>
  modelReply(JSON.stringify({ reply, action }));

/** Deps with a scripted OpenRouter (mocked fetch) and spy booking services. */
function harness(
  t: Thread | null,
  replies: FetchReply[],
  overrides: Partial<TurnDeps> = {},
) {
  const queue = [...replies];
  const requests: Array<{ messages: Array<{ role: string; content: string }> }> =
    [];
  const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
    requests.push(JSON.parse(String(init?.body)));
    const next = queue.shift();
    if (!next) throw new Error("no scripted model reply");
    return new Response(JSON.stringify(next.body ?? {}), {
      status: next.status ?? 200,
    });
  }) as unknown as typeof fetch;

  const spies = {
    book: vi.fn<TurnDeps["book"]>(
      overrides.book ??
        (async (input) => ({
          startsAt: input.startsAt.replace("Z", "+00:00"),
          durationMinutes: 30,
        })),
    ),
    listSlots: vi.fn<TurnDeps["listSlots"]>(
      overrides.listSlots ?? (async () => SLOTS),
    ),
    requestCustom: vi.fn<TurnDeps["requestCustom"]>(
      overrides.requestCustom ?? (async () => ({ received: true as const })),
    ),
    deliverBrief: vi.fn<TurnDeps["deliverBrief"]>(
      overrides.deliverBrief ?? (async () => ({ delivered: true })),
    ),
  };
  const deps: TurnDeps = {
    loadThread: async () => t,
    chat: (messages) => chatCompletion({ messages, fetchImpl, retryDelayMs: 0 }),
    getTimezone: async () => TZ,
    now: () => NOW,
    ...spies,
  };
  return { deps, spies, requests, fetchImpl };
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

const run = (h: ReturnType<typeof harness>) =>
  runAgentTurn({ conversationId: "conv-1" }, h.deps);

describe("a plain answer", () => {
  test("sends the thread and a Cairo-dated system prompt, returns the model's reply", async () => {
    const h = harness(
      thread([
        msg("customer", "hi", 10),
        msg("ai", "Welcome!", 9),
        msg("customer", "do you build mobile apps?"),
      ]),
      [json("Yes, we build web and mobile apps. What is your business?")],
    );
    const result = await run(h);

    expect(result).toMatchObject({
      reply: "Yes, we build web and mobile apps. What is your business?",
      outcome: "answered",
    });
    expect(result.calls).toHaveLength(1);
    expect(result.calls[0]).toMatchObject({
      purpose: "reply",
      model: "test/model:free",
      attempts: 1,
    });
    expect(h.requests).toHaveLength(1);
    const [system, ...history] = h.requests[0].messages;
    expect(system.role).toBe("system");
    expect(system.content).toContain("Thursday 2026-12-10");
    expect(system.content).toContain("14:00");
    expect(history).toEqual([
      { role: "user", content: "hi" },
      { role: "assistant", content: "Welcome!" },
      { role: "user", content: "do you build mobile apps?" },
    ]);
  });

  test("accepts JSON wrapped in a code fence", async () => {
    const h = harness(thread([msg("customer", "how are things?")]), [
      modelReply('```json\n{"reply":"Fine, thanks!","action":{"type":"none"}}\n```'),
    ]);
    expect(await run(h)).toMatchObject({ reply: "Fine, thanks!", outcome: "answered" });
  });

  test("a missing action means none", async () => {
    const h = harness(thread([msg("customer", "services?")]), [
      modelReply('{"reply":"We build software."}'),
    ]);
    expect(await run(h)).toMatchObject({
      reply: "We build software.",
      outcome: "answered",
    });
  });

  test("only the last 12 messages are the caller's concern; each is capped at 1000 chars", async () => {
    const long = "x".repeat(5000);
    const h = harness(thread([msg("customer", long)]), [json("ok")]);
    await run(h);
    expect(h.requests[0].messages[1].content).toHaveLength(1000);
  });

  test("no_reply sends nothing", async () => {
    const h = harness(thread([msg("customer", "ok great")]), [
      modelReply('{"reply":"","action":{"type":"no_reply"}}'),
    ]);
    expect(await run(h)).toMatchObject({ reply: null, outcome: "no_reply" });
  });

  test("does nothing when the last message is not the customer's", async () => {
    const h = harness(
      thread([msg("customer", "hi", 5), msg("admin", "Hello, a human here", 1)]),
      [],
    );
    expect(await run(h)).toEqual({
      reply: null,
      outcome: "not_awaiting_reply",
      calls: [],
    });
    expect(h.fetchImpl).not.toHaveBeenCalled();
  });

  test("a busy notice is not a reply: the model never sees it and the turn still answers", async () => {
    const h = harness(
      thread([
        msg("customer", "hi", 10),
        msg("ai", "Welcome!", 9),
        msg("customer", "do you build mobile apps?", 2),
        msg("ai", BUSY.en, 1),
      ]),
      [json("Yes, we do.")],
    );
    expect(await run(h)).toMatchObject({ reply: "Yes, we do.", outcome: "answered" });
    const [, ...history] = h.requests[0].messages;
    expect(history).toEqual([
      { role: "user", content: "hi" },
      { role: "assistant", content: "Welcome!" },
      { role: "user", content: "do you build mobile apps?" },
    ]);
  });

  test("an unknown conversation is reported, not thrown", async () => {
    const h = harness(null, []);
    expect(await run(h)).toEqual({
      reply: null,
      outcome: "conversation_not_found",
      calls: [],
    });
  });
});

describe("invalid model output", () => {
  test("one repair retry, then the answer is used; both calls are recorded", async () => {
    const h = harness(thread([msg("customer", "price?")]), [
      modelReply('{"reply": "Sure! The price'),
      json("Each project is quoted after we understand the request."),
    ]);
    const result = await run(h);

    expect(result.outcome).toBe("answered");
    expect(result.reply).toBe(
      "Each project is quoted after we understand the request.",
    );
    expect(result.calls.map((c) => c.purpose)).toEqual(["reply", "repair"]);
    const repair = h.requests[1].messages;
    expect(repair.at(-2)).toEqual({
      role: "assistant",
      content: '{"reply": "Sure! The price',
    });
    expect(repair.at(-1)?.content).toContain("valid JSON");
  });

  test("plain text with no JSON is taken as the reply, with no second call", async () => {
    const h = harness(thread([msg("customer", "price?")]), [
      modelReply("Sure! The price depends on the project."),
    ]);
    const result = await run(h);
    expect(result).toMatchObject({
      reply: "Sure! The price depends on the project.",
      outcome: "answered",
    });
    expect(result.calls).toHaveLength(1);
  });

  test("near-miss shapes are read without a second call", async () => {
    const aliased = harness(thread([msg("customer", "price?")]), [
      modelReply('{"response":"Hi there","action":"none"}'),
    ]);
    const a = await run(aliased);
    expect(a).toMatchObject({ reply: "Hi there", outcome: "answered" });
    expect(a.calls).toHaveLength(1);

    const unknown = harness(thread([msg("customer", "price?")]), [
      modelReply('{"reply":"hi","action":{"type":"delete_everything"}}'),
    ]);
    const b = await run(unknown);
    expect(b).toMatchObject({ reply: "hi", outcome: "answered" });
    expect(b.calls).toHaveLength(1);
  });

  test("a known action with bad fields is still repaired", async () => {
    const h = harness(thread([msg("customer", "book me")]), [
      modelReply('{"reply":"ok","action":{"type":"book"}}'),
      json("Fixed."),
    ]);
    const result = await run(h);
    expect(result).toMatchObject({ reply: "Fixed.", outcome: "answered" });
    expect(result.calls.map((c) => c.purpose)).toEqual(["reply", "repair"]);
  });

  test("an empty plain answer is invalid", async () => {
    const h = harness(thread([msg("customer", "price?")]), [
      modelReply('{"reply":"","action":{"type":"none"}}'),
      json("Fixed."),
    ]);
    expect(await run(h)).toMatchObject({ reply: "Fixed." });
  });

  test("invalid twice gives the fixed fallback in the customer's language", async () => {
    const english = harness(thread([msg("customer", "price?")]), [
      modelReply("{nope"),
      modelReply("{still nope"),
    ]);
    const en = await run(english);
    expect(en).toMatchObject({ outcome: "fallback", failure: "invalid_output" });
    expect(en.reply).toContain("leave your name");
    expect(en.calls).toHaveLength(2);

    const arabic = harness(thread([msg("customer", "بكام؟")]), [
      modelReply("{nope"),
      modelReply("{nope"),
    ]);
    const ar = await run(arabic);
    expect(ar.reply).toContain("سيب اسمك");
  });
});

describe("repeat guard", () => {
  const repeated = "Here is what I understood: a booking system. Did I get that right?";
  const history = () =>
    thread([
      msg("customer", "I need a booking system"),
      msg("ai", repeated),
      msg("customer", "No, it is for a gym, not a salon"),
    ]);

  test("a reply equal to the last agent message triggers one more call and uses the new reply", async () => {
    const h = harness(history(), [
      json("  HERE is what I understood:   a booking system. Did I get that right?"),
      json("Got it, a booking system for your gym. Did I get that right?"),
    ]);
    const result = await run(h);

    expect(result.reply).toBe(
      "Got it, a booking system for your gym. Did I get that right?",
    );
    expect(result.outcome).toBe("answered");
    expect(result.calls.map((c) => c.purpose)).toEqual(["reply", "repeat"]);
    const sent = h.requests[1].messages;
    expect(sent.at(-2)?.role).toBe("assistant");
    expect(sent.at(-1)?.role).toBe("user");
    expect(sent.at(-1)?.content).toContain("You repeated your previous message");
  });

  test("keeps the original when the retry is invalid", async () => {
    const h = harness(history(), [json(repeated), modelReply("{not json")]);
    const result = await run(h);
    expect(result.reply).toBe(repeated);
    expect(result.outcome).toBe("answered");
    expect(result.calls.map((c) => c.purpose)).toEqual(["reply", "repeat"]);
  });

  test("keeps the original when the retry repeats it too", async () => {
    const h = harness(history(), [json(repeated), json(repeated)]);
    expect((await run(h)).reply).toBe(repeated);
  });

  test("keeps the original when the retry call fails", async () => {
    const h = harness(history(), [json(repeated), { status: 401 }]);
    const result = await run(h);
    expect(result.reply).toBe(repeated);
    expect(result.outcome).toBe("answered");
  });

  test("a different reply makes no extra call", async () => {
    const h = harness(history(), [json("Understood, a gym.")]);
    const result = await run(h);
    expect(result.calls).toHaveLength(1);
  });
});

describe("model failures", () => {
  test("a provider outage after the retry gives the fallback", async () => {
    const h = harness(thread([msg("customer", "price?")]), [
      { status: 503 },
      { status: 503 },
      { status: 503 },
    ]);
    const result = await run(h);
    expect(result).toMatchObject({ outcome: "fallback", failure: "http" });
    expect(result.reply).toContain("leave your name");
    expect(result.calls).toEqual([]);
    expect(h.fetchImpl).toHaveBeenCalledTimes(3);
  });

  test("a 429 is retried once and can still succeed", async () => {
    const h = harness(thread([msg("customer", "price?")]), [
      { status: 429 },
      json("Hello!"),
    ]);
    const result = await run(h);
    expect(result).toMatchObject({ reply: "Hello!", outcome: "answered" });
    expect(result.calls[0].attempts).toBe(2);
  });

  test("a missing key gives the fallback without any request", async () => {
    env.OPENROUTER_API_KEY = undefined;
    const h = harness(thread([msg("customer", "price?")]), []);
    const result = await run(h);
    env.OPENROUTER_API_KEY = "sk-or-test-key";
    expect(result).toMatchObject({
      outcome: "fallback",
      failure: "not_configured",
    });
    expect(h.fetchImpl).not.toHaveBeenCalled();
  });
});

describe("list_slots", () => {
  test("offers real slots in fixed text and drops the model's own reply", async () => {
    const h = harness(thread([msg("customer", "can we talk?")]), [
      json("Let me check - I have Monday 3am free!", { type: "list_slots" }),
    ]);
    const result = await run(h);

    expect(result.outcome).toBe("slots_offered");
    expect(h.spies.listSlots).toHaveBeenCalledWith(14);
    expect(result.reply).not.toContain("3am");
    expect(result.reply).toContain("free 30-minute consultation");
    expect(result.reply).toContain("Sunday 13 December");
    expect(result.reply).toContain("7:00 PM");
    expect(result.reply).toContain("Monday 14 December");
    // At most four slots are shown, never the whole list.
    expect(result.reply?.match(/\d{1,2}:\d{2} [AP]M/g)).toHaveLength(4);
    expect(result.calls).toHaveLength(1);
  });

  test("a requested day shows only that day", async () => {
    const h = harness(thread([msg("customer", "Monday?")]), [
      json("", { type: "list_slots", date: "2026-12-14" }),
    ]);
    const reply = (await run(h)).reply ?? "";
    expect(reply).toContain("Monday 14 December");
    expect(reply).not.toContain("Sunday 13 December");
  });

  test("a requested day with nothing open says so and shows the nearest days", async () => {
    const h = harness(thread([msg("customer", "Friday?")]), [
      json("", { type: "list_slots", date: "2026-12-18" }),
    ]);
    const reply = (await run(h)).reply ?? "";
    expect(reply).toContain("Nothing is open that day");
    expect(reply).toContain("Sunday 13 December");
  });

  test("Arabic customers get an Arabic offer", async () => {
    const h = harness(thread([msg("customer", "عايز احجز مكالمة")]), [
      json("", { type: "list_slots" }),
    ]);
    const reply = (await run(h)).reply ?? "";
    expect(reply).toContain("مواعيد فاضية");
    expect(reply).toContain("7:00");
  });

  test("no open slots offers a custom time instead", async () => {
    const h = harness(thread([msg("customer", "can we talk?")]), [
      json("", { type: "list_slots" }),
    ], {
      listSlots: vi.fn(async () => ({ ...SLOTS, days: [] })),
    });
    expect((await run(h)).reply).toContain("don't see open times");
  });

  test("booking switched off is a friendly message", async () => {
    const h = harness(thread([msg("customer", "can we talk?")]), [
      json("", { type: "list_slots" }),
    ], {
      listSlots: vi.fn(async () => {
        throw new BookingBotError("booking_disabled", "off");
      }),
    });
    const result = await run(h);
    expect(result).toMatchObject({
      outcome: "booking_error",
      failure: "booking_disabled",
    });
    expect(result.reply).toContain("Online booking is paused");
  });
});

describe("book", () => {
  const bookAction = { type: "book", startsAt: "2026-12-14T19:30:00" };

  test("books with the conversation's phone (never the model's) and its name over the model's", async () => {
    const h = harness(
      thread([
        msg("customer", "I run a cafe and need a booking system", 5),
        msg("ai", "Here are some times", 4),
        msg("customer", "Monday 7:30 pm please"),
      ]),
      [
        modelReply(
          JSON.stringify({
            reply: "Booked for you!",
            action: {
              ...bookAction,
              whatsappPhone: "+19999999999",
              name: "Mallory",
            },
          }),
        ),
      ],
    );
    const result = await run(h);

    expect(h.spies.book).toHaveBeenCalledTimes(1);
    const input = h.spies.book.mock.calls[0][0];
    // A WhatsApp thread books with the WhatsApp source.
    expect(h.spies.book.mock.calls[0][1]).toBe("whatsapp");
    expect(input).toMatchObject({
      name: "Ahmed Ali",
      whatsappPhone: "+201123862218",
      businessName: "Not provided",
      locale: "en",
      // 19:30 Cairo (UTC+2) is 17:30 UTC
      startsAt: "2026-12-14T17:30:00.000Z",
    });
    expect(input.need).toContain("I run a cafe");
    expect(JSON.stringify(input)).not.toContain("Mallory");
    expect(JSON.stringify(input)).not.toContain("9999999999");

    expect(result.outcome).toBe("booked");
    expect(result.reply).toContain("Monday 14 December");
    expect(result.reply).toContain("7:30 PM");
    expect(result.reply).not.toBe("Booked for you!");
  });

  test("an offset in startsAt is respected", async () => {
    const h = harness(thread([msg("customer", "the first one")]), [
      json("", { type: "book", startsAt: "2026-12-14T19:30:00+02:00" }),
    ]);
    await run(h);
    expect(h.spies.book.mock.calls[0][0].startsAt).toBe("2026-12-14T17:30:00.000Z");
  });

  test("an Arabic customer gets an Arabic confirmation", async () => {
    const h = harness(thread([msg("customer", "الميعاد الأول")]), [
      json("", bookAction),
    ]);
    const result = await run(h);
    expect(h.spies.book.mock.calls[0][0].locale).toBe("ar");
    expect(result.reply).toContain("تم حجز استشارتك");
  });

  test("a web visitor with no phone is asked for one and nothing is booked", async () => {
    const h = harness(
      thread([msg("customer", "the first time works")], {
        channel: "web",
        waId: null,
        contactName: null,
      }),
      [json("", bookAction)],
    );
    const result = await run(h);
    expect(result).toMatchObject({ outcome: "needs_phone" });
    expect(result.reply).toContain("WhatsApp number");
    expect(h.spies.book).not.toHaveBeenCalled();
  });

  test("a web visitor who typed their number is booked with it", async () => {
    const h = harness(
      thread(
        [
          msg("customer", "the first time works, my number is 0112 386 2218"),
        ],
        { channel: "web", waId: null, contactName: null },
      ),
      [json("", bookAction)],
    );
    await run(h);
    expect(h.spies.book.mock.calls[0][0]).toMatchObject({
      name: "Website visitor",
      whatsappPhone: "0112 386 2218",
    });
  });

  test("a web visitor's name from the chat is used when the conversation has none", async () => {
    const h = harness(
      thread([msg("customer", "My name is Sara Ahmed, 0112 386 2218")], {
        channel: "web",
        waId: null,
        contactName: null,
      }),
      [json("", { ...bookAction, name: "  Sara   Ahmed " })],
    );
    await run(h);
    expect(h.spies.book.mock.calls[0][0].name).toBe("Sara Ahmed");
  });

  test("an Arabic name is accepted", async () => {
    const h = harness(
      thread([msg("customer", "اسمي سارة أحمد 01123862218")], {
        channel: "web",
        waId: null,
        contactName: null,
      }),
      [json("", { ...bookAction, name: "سارة أحمد" })],
    );
    await run(h);
    expect(h.spies.book.mock.calls[0][0].name).toBe("سارة أحمد");
  });

  test("an invalid or overlong name is dropped without failing the answer", async () => {
    for (const name of ["+201000000000", "x".repeat(81), "<script>", 42]) {
      const h = harness(
        thread([msg("customer", "first slot, 0112 386 2218")], {
          channel: "web",
          waId: null,
          contactName: null,
        }),
        [json("", { ...bookAction, name })],
      );
      const result = await run(h);
      expect(result.calls).toHaveLength(1);
      expect(h.spies.book.mock.calls[0][0].name).toBe("Website visitor");
    }
  });

  test("a slot taken meanwhile gets an apology and a fresh offer", async () => {
    const h = harness(thread([msg("customer", "the first one")]), [
      json("", bookAction),
    ], {
      book: vi.fn(async () => {
        throw new BookingBotError("slot_unavailable", "taken");
      }),
    });
    const result = await run(h);
    expect(result.outcome).toBe("slots_offered");
    expect(result.reply).toContain("that time was just taken");
    expect(result.reply).toContain("Sunday 13 December");
    expect(h.spies.listSlots).toHaveBeenCalledTimes(1);
  });

  test.each<[BookingBotErrorCode, string]>([
    ["already_booked", "already have an upcoming consultation"],
    ["rate_limited", "a lot of booking attempts"],
    ["invalid_phone", "doesn't look right"],
    ["booking_disabled", "Online booking is paused"],
  ])("%s becomes a friendly reply", async (code, text) => {
    const h = harness(thread([msg("customer", "the first one")]), [
      json("", bookAction),
    ], {
      book: vi.fn(async () => {
        throw new BookingBotError(code, "internal message that must not leak");
      }),
    });
    const result = await run(h);
    expect(result).toMatchObject({ outcome: "booking_error", failure: code });
    expect(result.reply).toContain(text);
    expect(result.reply).not.toContain("internal message");
  });

  test("an unexpected booking error becomes a generic reply and does not leak", async () => {
    const h = harness(thread([msg("customer", "the first one")]), [
      json("", bookAction),
    ], {
      book: vi.fn(async () => {
        throw new Error("connection string postgres://secret");
      }),
    });
    const result = await run(h);
    expect(result.outcome).toBe("booking_error");
    expect(result.reply).toContain("Something went wrong with the booking");
    expect(JSON.stringify(result)).not.toContain("postgres://");
  });

  test("a startsAt that is not a time falls back to offering slots", async () => {
    const h = harness(thread([msg("customer", "tomorrow evening")]), [
      json("", { type: "book", startsAt: "tomorrow evening" }),
    ]);
    const result = await run(h);
    expect(result.outcome).toBe("slots_offered");
    expect(h.spies.book).not.toHaveBeenCalled();
  });
});

describe("custom_time", () => {
  test("records the preferred times against the conversation's phone", async () => {
    const h = harness(
      thread([
        msg("customer", "need a call about a school system", 5),
        msg("ai", "Here are some times", 4),
        msg("customer", "none of those work, Fridays after 9pm?"),
      ]),
      [json("ignored", { type: "custom_time", note: "Fridays after 9 pm" })],
    );
    const result = await run(h);

    expect(h.spies.requestCustom).toHaveBeenCalledTimes(1);
    const input = h.spies.requestCustom.mock.calls[0][0];
    expect(h.spies.requestCustom.mock.calls[0][1]).toBe("whatsapp");
    expect(input).toMatchObject({
      name: "Ahmed Ali",
      whatsappPhone: "+201123862218",
      preferredTimes: [
        "Fridays after 9 pm",
        "none of those work, Fridays after 9pm?",
      ],
    });
    expect(result.outcome).toBe("custom_time_requested");
    expect(result.reply).toContain("passed your preferred times to the team");
  });

  test("a web visitor's stated name is used for the request", async () => {
    const h = harness(
      thread([msg("customer", "I'm Omar, Fridays please, 0112 386 2218")], {
        channel: "web",
        waId: null,
        contactName: null,
      }),
      [json("", { type: "custom_time", note: "Fridays", name: "Omar" })],
    );
    await run(h);
    expect(h.spies.requestCustom.mock.calls[0][0].name).toBe("Omar");
    expect(h.spies.requestCustom.mock.calls[0][1]).toBe("ai_chat");
  });

  test("a rate-limited request is a friendly reply", async () => {
    const h = harness(thread([msg("customer", "Fridays")]), [
      json("", { type: "custom_time", note: "Fridays" }),
    ], {
      requestCustom: vi.fn(async () => {
        throw new BookingBotError("rate_limited", "slow down");
      }),
    });
    expect(await run(h)).toMatchObject({
      outcome: "booking_error",
      failure: "rate_limited",
    });
  });
});

describe("helpers", () => {
  test("toChatHistory maps roles, merges neighbours and skips empties", () => {
    expect(
      toChatHistory([
        msg("customer", "a"),
        msg("customer", "b"),
        msg("ai", "c"),
        msg("admin", "d"),
        msg("customer", "   "),
        msg("customer", "e\u0000f"),
      ]),
    ).toEqual([
      { role: "user", content: "a\nb" },
      { role: "assistant", content: "c\nd" },
      { role: "user", content: "ef" },
    ]);
  });

  test("phoneFromMessages finds the newest customer number, including Arabic digits", () => {
    expect(
      phoneFromMessages([
        msg("customer", "call 01011112222"),
        msg("ai", "call 09998887777"),
        msg("customer", "better: ٠١١٢٣٨٦٢٢١٨"),
      ]),
    ).toBe("01123862218");
    expect(phoneFromMessages([msg("customer", "no number, 2 pm")])).toBeNull();
    expect(phoneFromMessages([msg("customer", "order 123456")])).toBeNull();
  });

  test("resolveStartsAt reads local time as Cairo and rejects nonsense", () => {
    expect(resolveStartsAt("2026-12-14T19:30:00", TZ)?.toISOString()).toBe(
      "2026-12-14T17:30:00.000Z",
    );
    // Summer is UTC+3
    expect(resolveStartsAt("2026-07-14T19:30", TZ)?.toISOString()).toBe(
      "2026-07-14T16:30:00.000Z",
    );
    expect(resolveStartsAt("2026-12-14T19:30:00Z", TZ)?.toISOString()).toBe(
      "2026-12-14T19:30:00.000Z",
    );
    expect(resolveStartsAt("2026-02-30T10:00:00", TZ)).toBeNull();
    expect(resolveStartsAt("next monday", TZ)).toBeNull();
    expect(resolveStartsAt("2026-12-14", TZ)).toBeNull();
  });

  test("buildOffer never shows more than four slots", () => {
    const offer = buildOffer(SLOTS, "en");
    expect(offer.match(/\d{1,2}:\d{2} [AP]M/g)).toHaveLength(4);
  });
});

describe("buildSystemPrompt", () => {
  const prompt = buildSystemPrompt({ now: NOW, timezone: TZ, channel: "whatsapp" });

  test("carries the site facts and the hard rules", () => {
    expect(prompt).toContain("Gateling Solutions");
    expect(prompt).toContain("Never give prices, estimates, discounts or deadlines");
    expect(prompt).toContain("free 30-minute consultation");
    expect(prompt).toContain("at most 3 times");
    expect(prompt).toContain("customer's language");
  });

  test("spells out the JSON contract and the five actions", () => {
    for (const type of ["none", "no_reply", "list_slots", "book", "custom_time"]) {
      expect(prompt).toContain(`"type": "${type}"`);
    }
    expect(prompt).toContain("ONE JSON object");
  });

  test("tells the model today's Cairo date", () => {
    expect(prompt).toContain("Thursday 2026-12-10, 14:00 (Africa/Cairo)");
  });

  test("the web channel asks for a phone number, WhatsApp never does", () => {
    const web = buildSystemPrompt({ now: NOW, timezone: TZ, channel: "web" });
    expect(web).toContain("ask them to type their WhatsApp number");
    expect(prompt).toContain("never ask for it");
  });
});

describe("the brief action (project discovery)", () => {
  const brief = {
    customer: { name: "Dina", business: "Smile Clinic", contact: "+20100" },
    problem: "We lose about 10 bookings a week on WhatsApp.",
    current_process: "Reception writes in a notebook.",
    users: "Two receptionists and the doctor.",
    first_version: "Online appointment booking.",
    success_measure: "Fewer missed bookings.",
    open_questions: ["Which branches?"],
  };
  const qualification = {
    verdict: "not_a_fit",
    reasons: ["No decision maker yet"],
    missing_info: ["decision maker"],
    confidence: "medium",
  };
  const action = { type: "brief", brief, qualification };
  const closing = "Thank you Dina, the team will review and get back to you.";

  test("sends the closing reply and hands the brief to delivery", async () => {
    const h = harness(thread([msg("customer", "yes, that is right")]), [
      json(closing, action),
    ]);
    const result = await run(h);

    expect(result).toMatchObject({ reply: closing, outcome: "brief_submitted" });
    expect(h.spies.deliverBrief).toHaveBeenCalledOnce();
    const delivery = h.spies.deliverBrief.mock.calls[0][0];
    expect(delivery.conversationId).toBe("conv-1");
    expect(delivery.qualification.verdict).toBe("not_a_fit");
    expect(delivery.brief.problem).toContain("10 bookings");
    // The contact comes from the conversation, never from the model.
    expect(delivery.contact).toEqual({
      name: "Ahmed Ali",
      business: "Smile Clinic",
      phone: "+201123862218",
      channel: "whatsapp",
    });
    expect(JSON.stringify(delivery)).not.toContain("+20100");
  });

  test("a web visitor's contact is the phone typed in the thread, or none", async () => {
    const web = { channel: "web", waId: null, contactName: null } as const;
    const typed = harness(
      thread(
        [msg("customer", "my number is 0100 123 4567", 3), msg("customer", "yes")],
        web,
      ),
      [json(closing, action)],
    );
    await run(typed);
    expect(typed.spies.deliverBrief.mock.calls[0][0].contact).toMatchObject({
      name: "Dina",
      phone: "0100 123 4567",
      channel: "web",
    });

    const none = harness(thread([msg("customer", "yes")], web), [
      json(closing, action),
    ]);
    await run(none);
    expect(none.spies.deliverBrief.mock.calls[0][0].contact.phone).toBeNull();
  });

  test("the verdict never reaches the customer", async () => {
    for (const leaky of [
      "Thanks! Verdict: not_a_fit, we will not pursue it.",
      "Thanks, this one needs work on our side.",
      "",
    ]) {
      const h = harness(thread([msg("customer", "yes")]), [
        json(leaky, action),
      ]);
      const result = await run(h);
      expect(result.outcome).toBe("brief_submitted");
      expect(result.reply).toContain("Gateling team will review");
      expect(result.reply).not.toMatch(/not_a_fit|verdict|needs work/i);
    }
    const ok = await run(
      harness(thread([msg("customer", "yes")]), [json(closing, action)]),
    );
    expect(ok.reply).not.toMatch(/not_a_fit|needs_work|verdict/i);
  });

  test("an invalid brief still sends the reply, stores nothing and logs a code", async () => {
    const h = harness(thread([msg("customer", "yes")]), [
      json(closing, {
        type: "brief",
        brief: { problem: "" },
        qualification: { verdict: "great" },
      }),
    ]);
    const result = await run(h);
    expect(result).toMatchObject({
      reply: closing,
      outcome: "answered",
      failure: "invalid_brief",
    });
    expect(h.spies.deliverBrief).not.toHaveBeenCalled();
    expect(result.calls).toHaveLength(1);
  });

  test("a delivery failure does not fail the turn", async () => {
    const h = harness(
      thread([msg("customer", "yes")]),
      [json(closing, action)],
      {
        deliverBrief: async () => {
          throw new Error("db down");
        },
      },
    );
    expect(await run(h)).toMatchObject({
      reply: closing,
      outcome: "answered",
      failure: "brief_delivery_failed",
    });
  });

  test("a repeat brief the same day is reported as a duplicate", async () => {
    const h = harness(
      thread([msg("customer", "yes")]),
      [json(closing, action)],
      { deliverBrief: async () => ({ delivered: false }) },
    );
    expect(await run(h)).toMatchObject({
      reply: closing,
      outcome: "brief_duplicate",
    });
  });
});
