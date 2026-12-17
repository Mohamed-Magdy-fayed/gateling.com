import "server-only";

import { TZDate } from "@date-fns/tz";
import { desc, eq } from "drizzle-orm";
import { z } from "zod";

import { db } from "@/drizzle";
import {
  InboxConversationsTable,
  InboxMessagesTable,
} from "@/drizzle/schema";
import {
  AGENT_ACTOR_ID,
  type AgentBookingSource,
  agentSourceOfChannel,
} from "@/features/system/bookings/lib/agent-booking";
import { BOT_MAX_DAYS } from "@/features/system/bookings/lib/bot-slots";
import { getBookingSettings } from "@/features/system/bookings/lib/settings";
import type {
  BookConsultationInput,
  RequestCustomTimeInput,
} from "@/features/system/bookings/server/bot-schemas";
import {
  type BookedConsultation,
  BookingBotError,
  bookConsultation,
  type ListedSlots,
  listAvailableSlots,
  requestCustomTime,
} from "@/features/system/bookings/server/bot-service";
import { DEFAULT_BUSINESS_TIMEZONE } from "@/features/system/settings/lib/system-settings-registry";

import {
  type BriefContact,
  type BriefDelivery,
  type BriefDeliveryResult,
  briefActionSchema,
} from "../lib/brief";
import {
  ALREADY_BOOKED,
  type AgentLocale,
  BOOKING_DISABLED,
  BOOKING_ERROR,
  bookedReply,
  BRIEF_CLOSING,
  CUSTOM_TIME_RECEIVED,
  detectLocale,
  FALLBACK,
  INVALID_PHONE,
  isBusyNotice,
  NEEDS_PHONE,
  NO_OPEN_SLOTS,
  type OfferedDayText,
  offerReply,
  pick,
  RATE_LIMITED,
  SLOT_TAKEN,
} from "../lib/replies";
import {
  type ChatCompletion,
  type ChatMessage,
  chatCompletion,
  OpenRouterError,
  parseModelJson,
} from "./openrouter";
import { deliverBriefToOwner } from "./brief-deps";
import { buildSystemPrompt } from "./prompt";

/**
 * One turn of the customer agent: read the thread, ask the model, validate
 * its JSON answer, run the action it chose. It sends nothing and stores
 * nothing; the caller (the Inngest job) stores and delivers the returned
 * reply and charges the returned model calls against the budget.
 *
 * Which text the customer sees:
 * - `none`: the model's own reply.
 * - `list_slots`, `book`, `custom_time`: fixed text built here from the
 *   booking service's real answer. The model's `reply` is dropped on
 *   purpose: a model that says "booked!" or lists a time the service never
 *   returned would be a lie to a customer. It also saves the second model
 *   call a phrased offer would cost, which matters on a 1,000-a-day budget.
 */

const HISTORY_LIMIT = 30;
const MAX_MESSAGE_CHARS = 1000;
const MAX_OFFERED_SLOTS = 4;
const MAX_REPLY_CHARS = 1500;

const optionalDate = z.preprocess(
  (value) => (value === null || value === "" ? undefined : value),
  z.iso.date().optional(),
);

/**
 * A name the customer gave in the chat ("My name is …"), as the model passed
 * it: letters (any script), spaces, apostrophes, dots and hyphens, at most 80
 * characters. Anything else becomes undefined rather than failing the whole
 * answer, so a bad name never costs a repair call or a booking.
 */
export const customerNameSchema = z
  .string()
  .transform((value) => value.replace(/\s+/g, " ").trim())
  .pipe(
    z
      .string()
      .min(1)
      .max(80)
      .regex(/^[\p{L}\p{M}][\p{L}\p{M}' .-]*$/u),
  )
  .optional()
  .catch(undefined);

export const agentActionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("none") }),
  z.object({ type: z.literal("no_reply") }),
  z.object({ type: z.literal("list_slots"), date: optionalDate }),
  z.object({
    type: z.literal("book"),
    startsAt: z.string().trim().min(10).max(40),
    name: customerNameSchema,
  }),
  z.object({
    type: z.literal("custom_time"),
    note: z.string().trim().min(1).max(500),
    name: customerNameSchema,
  }),
  // The brief is only checked loosely here, so a bad brief cannot fail the
  // whole answer; `briefActionSchema` validates it strictly in the turn.
  z.object({
    type: z.literal("brief"),
    brief: z.unknown(),
    qualification: z.unknown(),
  }),
]);
export type AgentAction = z.infer<typeof agentActionSchema>;

export const agentReplySchema = z
  .object({
    reply: z.string().trim().max(4000).default(""),
    action: agentActionSchema.default({ type: "none" }),
  })
  .refine(
    (value) => value.action.type !== "none" || value.reply.length > 0,
    "A plain answer needs a reply.",
  );
export type AgentReply = z.infer<typeof agentReplySchema>;

const KNOWN_ACTIONS = new Set<string>(
  agentActionSchema.options.map((option) => option.shape.type.value),
);

/**
 * Reads a model's answer as leniently as is safe, so a near-miss does not
 * cost a second model call (Nemotron Ultra's first answer needed one in
 * live tests on 2026-12-15):
 * - `response`, `message` or `answer` stand in for a missing `reply`;
 * - an action given as a bare string ("none") becomes `{ type }`;
 * - an action of a type the site does not know becomes a plain answer when
 *   there is reply text (a known action with bad fields is still repaired);
 * - plain text with no JSON and no markup is taken as the reply itself.
 * `reason` says why nothing could be read; it never holds message text.
 */
export function readAgentReply(
  content: string,
): { reply: AgentReply } | { reason: string } {
  const raw = parseModelJson(content);
  if (raw === undefined) {
    const text = content.trim();
    if (text && !/[{}<]/.test(text) && !text.startsWith("```")) {
      const plain = agentReplySchema.safeParse({ reply: text });
      if (plain.success) return { reply: plain.data };
    }
    return { reason: text ? "no_json" : "empty" };
  }
  const object = { ...(raw as Record<string, unknown>) };
  if (typeof object.reply !== "string") {
    const alias = ["response", "message", "answer"].find(
      (key) => typeof object[key] === "string",
    );
    if (alias) object.reply = object[alias];
  }
  if (typeof object.action === "string") object.action = { type: object.action };
  const action = object.action as { type?: unknown } | undefined;
  if (
    action &&
    typeof action === "object" &&
    !KNOWN_ACTIONS.has(String(action.type)) &&
    typeof object.reply === "string" &&
    object.reply.trim()
  ) {
    object.action = { type: "none" };
  }
  const result = agentReplySchema.safeParse(object);
  if (result.success) return { reply: result.data };
  const paths = [
    ...new Set(result.error.issues.map((issue) => issue.path.join(".") || "root")),
  ];
  return { reason: `schema ${paths.join(",").slice(0, 120)}` };
}

export type ModelCallRecord = {
  purpose: "reply" | "repair" | "repeat";
  model: string | null;
  /** HTTP requests this call used (2 when the first was retried). */
  attempts: number;
  promptChars: number;
  completionChars: number;
};

export type AgentTurnOutcome =
  | "answered"
  | "no_reply"
  | "slots_offered"
  | "booked"
  | "custom_time_requested"
  | "brief_submitted"
  | "brief_duplicate"
  | "needs_phone"
  | "booking_error"
  | "fallback"
  | "conversation_not_found"
  | "not_awaiting_reply";

export type AgentTurnResult = {
  /** The text to send, or null to send nothing. */
  reply: string | null;
  outcome: AgentTurnOutcome;
  /** Model calls made, for the budget counters. Lengths only, never text. */
  calls: ModelCallRecord[];
  /** Why the fallback was used: an OpenRouter error code or `invalid_output`. */
  failure?: string;
};

export type ThreadMessage = {
  sender: "customer" | "ai" | "admin";
  body: string;
  createdAt: Date;
};

export type Thread = {
  conversation: {
    id: string;
    channel: "whatsapp" | "web";
    waId: string | null;
    contactName: string | null;
  };
  /** Oldest first. */
  messages: ThreadMessage[];
};

export type TurnDeps = {
  loadThread: (conversationId: string) => Promise<Thread | null>;
  chat: (messages: ChatMessage[], senderId?: string) => Promise<ChatCompletion>;
  getTimezone: () => Promise<string>;
  listSlots: (days: number) => Promise<ListedSlots>;
  book: (
    input: BookConsultationInput,
    source: AgentBookingSource,
  ) => Promise<BookedConsultation>;
  requestCustom: (
    input: RequestCustomTimeInput,
    source: AgentBookingSource,
  ) => Promise<{ received: true }>;
  /** Stores the brief for the owner and emails them; once per conversation per day. */
  deliverBrief: (delivery: BriefDelivery) => Promise<BriefDeliveryResult>;
  now: () => Date;
};

async function loadThreadFromDb(
  conversationId: string,
): Promise<Thread | null> {
  const [conversation] = await db
    .select({
      id: InboxConversationsTable.id,
      channel: InboxConversationsTable.channel,
      waId: InboxConversationsTable.waId,
      contactName: InboxConversationsTable.contactName,
    })
    .from(InboxConversationsTable)
    .where(eq(InboxConversationsTable.id, conversationId))
    .limit(1);
  if (!conversation) return null;
  const rows = await db
    .select({
      sender: InboxMessagesTable.sender,
      body: InboxMessagesTable.body,
      createdAt: InboxMessagesTable.createdAt,
    })
    .from(InboxMessagesTable)
    .where(eq(InboxMessagesTable.conversationId, conversationId))
    .orderBy(desc(InboxMessagesTable.createdAt))
    .limit(HISTORY_LIMIT);
  return { conversation, messages: rows.reverse() };
}

const defaultDeps: TurnDeps = {
  loadThread: loadThreadFromDb,
  chat: (messages, senderId) => chatCompletion({ messages, senderId }),
  getTimezone: async () =>
    (await getBookingSettings(db)).timezone || DEFAULT_BUSINESS_TIMEZONE,
  listSlots: (days) => listAvailableSlots(db, { days }),
  book: (input, source) => bookConsultation(db, AGENT_ACTOR_ID, input, source),
  requestCustom: (input, source) =>
    requestCustomTime(db, AGENT_ACTOR_ID, input, source),
  deliverBrief: deliverBriefToOwner,
  now: () => new Date(),
};

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------

const CONTROL_CHARS = /[^\P{Cc}\n\t]/gu;
const clean = (text: string) => text.replace(CONTROL_CHARS, "").trim();

/** One line, no control characters, at most `max` characters. */
function oneLine(text: string, max: number): string {
  return clean(text).replace(/\s+/g, " ").slice(0, max).trim();
}

/** The thread as chat messages: customer = user, agent and admin = assistant. */
export function toChatHistory(messages: ThreadMessage[]): ChatMessage[] {
  const out: ChatMessage[] = [];
  for (const message of messages) {
    const role = message.sender === "customer" ? "user" : "assistant";
    const content = clean(message.body).slice(0, MAX_MESSAGE_CHARS);
    if (!content) continue;
    const last = out[out.length - 1];
    if (last && last.role === role) last.content += `\n${content}`;
    else out.push({ role, content });
  }
  return out;
}

const PHONE_CANDIDATE = /\+?\d[\d\s\-().]{8,18}\d/g;

/** The newest phone-like number the customer typed, or null. */
export function phoneFromMessages(messages: ThreadMessage[]): string | null {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const message = messages[i];
    if (message.sender !== "customer") continue;
    const text = message.body.replace(/[٠-٩]/g, (d) =>
      String(d.charCodeAt(0) - 0x660),
    );
    const found = [...text.matchAll(PHONE_CANDIDATE)].map((m) => m[0].trim());
    for (let j = found.length - 1; j >= 0; j -= 1) {
      const digits = found[j].replace(/\D/g, "").length;
      if (digits >= 10 && digits <= 15) return found[j];
    }
  }
  return null;
}

const LOCAL_ISO =
  /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?$/;
const HAS_OFFSET = /(?:Z|[+-]\d{2}:?\d{2})$/i;

/**
 * The instant a model-written `startsAt` means. An ISO string with an offset
 * is taken as written; one without is Cairo (business-timezone) local time,
 * which is how the prompt asks for it. Null when it is not a real time.
 */
export function resolveStartsAt(value: string, timezone: string): Date | null {
  const text = value.trim();
  if (HAS_OFFSET.test(text)) {
    const date = new Date(text);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  const match = LOCAL_ISO.exec(text);
  if (!match) return null;
  const [year, month, day, hour, minute, second] = match
    .slice(1)
    .map((part) => (part === undefined ? 0 : Number(part)));
  const local = new TZDate(
    year,
    month - 1,
    day,
    hour,
    minute,
    second,
    timezone,
  );
  if (
    Number.isNaN(local.getTime()) ||
    local.getMonth() !== month - 1 ||
    local.getDate() !== day
  ) {
    return null;
  }
  return new Date(local.getTime());
}

function formatDay(date: Date, locale: AgentLocale, timezone: string): string {
  return new Intl.DateTimeFormat(
    locale === "ar" ? "ar-EG-u-nu-latn" : "en-GB",
    { weekday: "long", day: "numeric", month: "long", timeZone: timezone },
  ).format(date);
}

function formatTime(date: Date, locale: AgentLocale, timezone: string): string {
  return new Intl.DateTimeFormat(
    locale === "ar" ? "ar-EG-u-nu-latn" : "en-US",
    { hour: "numeric", minute: "2-digit", hour12: true, timeZone: timezone },
  )
    .format(date)
    .replace(/[\u202f\u00a0]/g, " ");
}

/**
 * At most `MAX_OFFERED_SLOTS` open times, earliest first. When a date was
 * asked for and has open times, only that day is shown; when it has none the
 * nearest days are shown and the text says so.
 */
export function buildOffer(
  slots: ListedSlots,
  locale: AgentLocale,
  date?: string,
): string {
  const asked = date ? slots.days.find((day) => day.date === date) : undefined;
  const source = asked ? [asked] : slots.days;
  const days: OfferedDayText[] = [];
  let remaining = MAX_OFFERED_SLOTS;
  for (const day of source) {
    if (remaining <= 0) break;
    const taken = day.slots.slice(0, remaining);
    if (taken.length === 0) continue;
    remaining -= taken.length;
    const first = new Date(taken[0]);
    days.push({
      day: formatDay(first, locale, slots.timezone),
      times: taken.map((iso) =>
        formatTime(new Date(iso), locale, slots.timezone),
      ),
    });
  }
  if (days.length === 0) return pick(NO_OPEN_SLOTS, locale);
  return offerReply(days, locale, {
    dateUnavailable: Boolean(date) && !asked,
  });
}

/** Words that would give the internal verdict away if the model put them in its reply. */
const VERDICT_LEAK =
  /not[_ ]a[_ ]fit|needs[_ ]work|verdict|qualification|\bconfidence\b/i;

/** The model's closing thank-you, or the fixed one when it is empty or leaks the verdict. */
function closingText(reply: string, locale: AgentLocale): string {
  const text = reply.trim();
  return text && !VERDICT_LEAK.test(text) ? text : pick(BRIEF_CLOSING, locale);
}

function cairoDate(now: Date, timezone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

// ---------------------------------------------------------------------------
// The turn
// ---------------------------------------------------------------------------

const REPAIR_INSTRUCTION =
  'Your last answer was not a valid JSON object of the required shape. Answer again with ONLY the JSON object {"reply": "...", "action": {"type": "..."}} and nothing else.';

const REPEAT_INSTRUCTION =
  'You repeated your previous message. The customer\'s last message changes things: answer it directly, applying any correction, without repeating yourself. Reply in the same JSON format {"reply": "...", "action": {"type": "..."}}.';

const normalise = (text: string) =>
  text.toLowerCase().replace(/\s+/g, " ").trim();

export async function runAgentTurn(
  input: { conversationId: string },
  deps: TurnDeps = defaultDeps,
): Promise<AgentTurnResult> {
  const loaded = await deps.loadThread(input.conversationId);
  if (!loaded) {
    return { reply: null, outcome: "conversation_not_found", calls: [] };
  }
  // A busy notice is not a reply: the model never reads it, and a retried
  // turn still sees the customer's message as the last one.
  const thread: Thread = {
    ...loaded,
    messages: loaded.messages.filter(
      (message) => !(message.sender === "ai" && isBusyNotice(message.body)),
    ),
  };
  const customerMessages = thread.messages.filter(
    (message) => message.sender === "customer",
  );
  const last = thread.messages[thread.messages.length - 1];
  if (!last || last.sender !== "customer") {
    // Nothing new to answer (an admin or the agent spoke last).
    return { reply: null, outcome: "not_awaiting_reply", calls: [] };
  }
  const locale = detectLocale(last.body);
  const now = deps.now();
  const timezone = await deps.getTimezone();
  const calls: ModelCallRecord[] = [];

  const fallback = (failure: string): AgentTurnResult => ({
    reply: pick(FALLBACK, locale),
    outcome: "fallback",
    calls,
    failure,
  });

  const system = buildSystemPrompt({
    now,
    timezone,
    channel: thread.conversation.channel,
  });
  const messages: ChatMessage[] = [
    { role: "system", content: system },
    ...toChatHistory(thread.messages),
  ];

  const ask = async (
    purpose: ModelCallRecord["purpose"],
    payload: ChatMessage[],
  ): Promise<string> => {
    const completion = await deps.chat(payload, thread.conversation.id);
    calls.push({
      purpose,
      model: completion.model,
      attempts: completion.attempts,
      promptChars: payload.reduce((sum, m) => sum + m.content.length, 0),
      completionChars: completion.content.length,
    });
    return completion.content;
  };

  let parsed: AgentReply | undefined;
  try {
    const first = await ask("reply", messages);
    const read = readAgentReply(first);
    if ("reply" in read) {
      parsed = read.reply;
    } else {
      console.warn(`[agent] first answer unreadable (${read.reason}), repairing`);
      const second = await ask("repair", [
        ...messages,
        { role: "assistant", content: first.slice(0, MAX_REPLY_CHARS) },
        { role: "user", content: REPAIR_INSTRUCTION },
      ]);
      const again = readAgentReply(second);
      parsed = "reply" in again ? again.reply : undefined;
    }
  } catch (error) {
    const code = error instanceof OpenRouterError ? error.code : "unexpected";
    const status =
      error instanceof OpenRouterError && error.status ? ` ${error.status}` : "";
    console.error(`[agent] model call failed: ${code}${status}`);
    return fallback(code);
  }
  if (!parsed) return fallback("invalid_output");

  // Repeat guard: a model that says the same thing twice ignored the
  // customer's last message. Ask once more; never fail the turn over it.
  const previousAgent = [...thread.messages]
    .reverse()
    .find((message) => message.sender !== "customer");
  if (
    previousAgent &&
    parsed.reply &&
    normalise(parsed.reply) === normalise(clean(previousAgent.body))
  ) {
    try {
      const again = await ask("repeat", [
        ...messages,
        { role: "assistant", content: parsed.reply.slice(0, MAX_REPLY_CHARS) },
        { role: "user", content: REPEAT_INSTRUCTION },
      ]);
      const retry = agentReplySchema.safeParse(parseModelJson(again)).data;
      if (retry && normalise(retry.reply) !== normalise(parsed.reply)) {
        parsed = retry;
      }
    } catch {
      console.error("[agent] repeat guard call failed");
    }
  }

  const { action } = parsed;
  const reply = parsed.reply.slice(0, MAX_REPLY_CHARS);

  if (action.type === "none") return { reply, outcome: "answered", calls };
  if (action.type === "no_reply") {
    return { reply: null, outcome: "no_reply", calls };
  }

  if (action.type === "brief") {
    return handleBrief(action, reply, {
      thread,
      locale,
      calls,
      deps,
    });
  }

  const offerSlots = async (
    date: string | undefined,
    prefix?: string,
  ): Promise<string> => {
    const slots = await deps.listSlots(BOT_MAX_DAYS);
    const offer = buildOffer(slots, locale, date);
    return prefix ? `${prefix}\n${offer}` : offer;
  };
  const bookingFailure = (error: unknown): AgentTurnResult => {
    const code = error instanceof BookingBotError ? error.code : "unexpected";
    if (code === "unexpected") {
      console.error("[agent] booking action failed unexpectedly");
    }
    const texts = {
      booking_disabled: BOOKING_DISABLED,
      already_booked: ALREADY_BOOKED,
      rate_limited: RATE_LIMITED,
      invalid_phone: INVALID_PHONE,
    } as const;
    const text =
      code in texts
        ? pick(texts[code as keyof typeof texts], locale)
        : pick(BOOKING_ERROR, locale);
    return { reply: text, outcome: "booking_error", calls, failure: code };
  };

  if (action.type === "list_slots") {
    try {
      const date = action.date;
      const today = cairoDate(now, timezone);
      return {
        reply: await offerSlots(date && date >= today ? date : undefined),
        outcome: "slots_offered",
        calls,
      };
    } catch (error) {
      return bookingFailure(error);
    }
  }

  // book and custom_time need who is asking, taken from the conversation.
  const waId = thread.conversation.waId;
  const phone = waId ? `+${waId}` : phoneFromMessages(thread.messages);
  if (!phone) {
    return { reply: pick(NEEDS_PHONE, locale), outcome: "needs_phone", calls };
  }
  // The conversation's own contact name wins (WhatsApp profile, signed-in
  // user); the name the customer typed in the chat is only a fallback.
  const name =
    oneLine(thread.conversation.contactName ?? "", 255) ||
    action.name ||
    (thread.conversation.channel === "whatsapp"
      ? "WhatsApp customer"
      : "Website visitor");
  const need =
    clean(
      customerMessages
        .slice(-3)
        .map((message) => message.body)
        .join(" / "),
    ).slice(0, MAX_MESSAGE_CHARS) || "Not provided";
  const contact = {
    name,
    whatsappPhone: phone,
    businessName: "Not provided",
    need,
  };
  const source = agentSourceOfChannel(thread.conversation.channel);

  if (action.type === "custom_time") {
    const preferred = [action.note, last.body]
      .map((text) => oneLine(text, 200))
      .filter((text, index, all) => text && all.indexOf(text) === index);
    try {
      await deps.requestCustom(
        { ...contact, preferredTimes: preferred },
        source,
      );
      return {
        reply: pick(CUSTOM_TIME_RECEIVED, locale),
        outcome: "custom_time_requested",
        calls,
      };
    } catch (error) {
      return bookingFailure(error);
    }
  }

  // action.type === "book"
  const startsAt = resolveStartsAt(action.startsAt, timezone);
  try {
    if (!startsAt) {
      return {
        reply: await offerSlots(undefined),
        outcome: "slots_offered",
        calls,
      };
    }
    const booked = await deps.book(
      {
        ...contact,
        startsAt: startsAt.toISOString(),
        locale,
      },
      source,
    );
    const when = new Date(booked.startsAt);
    return {
      reply: bookedReply(
        {
          day: formatDay(when, locale, timezone),
          time: formatTime(when, locale, timezone),
        },
        locale,
      ),
      outcome: "booked",
      calls,
    };
  } catch (error) {
    if (error instanceof BookingBotError && error.code === "slot_unavailable") {
      try {
        return {
          reply: await offerSlots(undefined, pick(SLOT_TAKEN, locale)),
          outcome: "slots_offered",
          calls,
        };
      } catch (offerError) {
        return bookingFailure(offerError);
      }
    }
    return bookingFailure(error);
  }
}

// ---------------------------------------------------------------------------
// The brief
// ---------------------------------------------------------------------------

/**
 * The end of a discovery interview. The customer only ever sees the closing
 * reply. A brief that fails validation or delivery never fails the turn: the
 * closing is still sent and a code is logged (never the brief text).
 */
async function handleBrief(
  action: Extract<AgentAction, { type: "brief" }>,
  reply: string,
  context: {
    thread: Thread;
    locale: AgentLocale;
    calls: ModelCallRecord[];
    deps: TurnDeps;
  },
): Promise<AgentTurnResult> {
  const { thread, locale, calls, deps } = context;
  const closing = closingText(reply, locale);
  const parsed = briefActionSchema.safeParse(action);
  if (!parsed.success) {
    console.error("[agent] brief rejected: invalid_brief");
    return { reply: closing, outcome: "answered", calls, failure: "invalid_brief" };
  }

  const { waId, contactName, channel } = thread.conversation;
  const contact: BriefContact = {
    name:
      oneLine(contactName ?? "", 255) ||
      parsed.data.brief.customer.name ||
      (channel === "whatsapp" ? "WhatsApp customer" : "Website visitor"),
    business: parsed.data.brief.customer.business,
    phone: waId ? `+${waId}` : phoneFromMessages(thread.messages),
    channel,
  };
  try {
    const { delivered } = await deps.deliverBrief({
      conversationId: thread.conversation.id,
      brief: parsed.data.brief,
      qualification: parsed.data.qualification,
      contact,
    });
    return {
      reply: closing,
      outcome: delivered ? "brief_submitted" : "brief_duplicate",
      calls,
    };
  } catch {
    console.error("[agent] brief delivery failed: brief_delivery_failed");
    return {
      reply: closing,
      outcome: "answered",
      calls,
      failure: "brief_delivery_failed",
    };
  }
}
