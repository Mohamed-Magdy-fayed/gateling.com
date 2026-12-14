/**
 * Who answers an inbound WhatsApp message (ADR-0013, increment 4). Pure, so
 * every branch is tested.
 *
 * - The owner's own number goes to the personal Hermes, exactly as before
 *   (only while that chat is AI-owned), and never to the customer agent.
 * - Every other sender goes to the in-app customer agent, unless a teammate
 *   took the chat over (`owner = human`): then nobody answers automatically.
 * - With the agent switched off for WhatsApp (setting 00026), every AI-owned
 *   message goes to Hermes, as before increment 4.
 * - A b2olak sign-in code request goes to b2olak, whoever owns the chat, so
 *   a customer always gets their code.
 * - A message already stored (a Meta retry) goes nowhere.
 */

export type InboundRoute = "hermes" | "agent" | "b2olak" | "none";

export type InboundRouteInput = {
  inserted: boolean;
  fromOwner: boolean;
  conversationOwner: "ai" | "human";
  agentOnWhatsApp: boolean;
  /** A b2olak code request, with forwarding to b2olak configured. */
  b2olakCode?: boolean;
};

export function routeWhatsAppInbound(input: InboundRouteInput): InboundRoute {
  if (!input.inserted) return "none";
  if (input.b2olakCode) return "b2olak";
  if (input.conversationOwner === "human") return "none";
  if (input.fromOwner || !input.agentOnWhatsApp) return "hermes";
  return "agent";
}

/**
 * The phrases b2olak's sign-in page prefills. Keep in step with
 * `packages/validators/src/whatsapp-code.ts` in the b2olak repo.
 */
const B2OLAK_CODE_PHRASES = [
  "كود بقولك",
  "بقولك كود",
  "b2olak code",
  "ba2olak code",
];

function normaliseText(value: string): string {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/\s+/g, " ")
    .trim();
}

const NORMALISED_B2OLAK_PHRASES = B2OLAK_CODE_PHRASES.map(normaliseText);

/** True when a message asks b2olak for a sign-in code. */
export function isB2olakCodeRequest(body: string): boolean {
  const text = normaliseText(body);
  return NORMALISED_B2OLAK_PHRASES.some((phrase) => text.startsWith(phrase));
}

/** Digits only, without a leading international `00`. */
function digitsOf(value: string): string {
  return value.replace(/\D/g, "").replace(/^00/, "");
}

/**
 * A configured WhatsApp number in the form Meta uses for `wa_id` and the
 * Cloud API takes for `to`: `+`, a leading `00`, spaces and dashes removed.
 * Null unless the result is an international number (10 to 20 digits, not
 * starting with 0): a local "01xxxxxxxxx" never matches a `wa_id`, so it is
 * treated as unset rather than silently matching nobody.
 */
export function normaliseWhatsAppNumber(
  value: string | null | undefined,
): string | null {
  if (!value) return null;
  const digits = digitsOf(value);
  return /^[1-9]\d{9,19}$/.test(digits) ? digits : null;
}

/**
 * True only when the sender's `wa_id` is exactly the owner's number. A full
 * match, not the last-ten-digits rule used for leads: this decides who
 * reaches the owner's personal agent, so a number from another country that
 * shares the last ten digits must not get through.
 */
export function isOwnerSender(
  waId: string,
  ownerNumber: string | null | undefined,
): boolean {
  const owner = normaliseWhatsAppNumber(ownerNumber);
  return owner !== null && digitsOf(waId) === owner;
}

export type AgentOnWhatsAppMode = {
  agentOnWhatsApp: boolean;
  /** Set when the switch is on but cannot be honoured; log it as a warning. */
  warning: "owner_number_missing" | null;
};

/**
 * Whether the customer agent answers WhatsApp in this run. The agent needs
 * the owner's number to keep the owner's own messages away from it; without
 * a usable number every message would look like a customer's and Hermes
 * would silently stop. So a switched-on agent with no owner number falls
 * back to the legacy mode (everything AI-owned goes to Hermes) and says why.
 */
export function agentOnWhatsAppMode(
  switchOn: boolean,
  ownerNumber: string | null | undefined,
): AgentOnWhatsAppMode {
  if (!switchOn) return { agentOnWhatsApp: false, warning: null };
  if (normaliseWhatsAppNumber(ownerNumber) === null) {
    return { agentOnWhatsApp: false, warning: "owner_number_missing" };
  }
  return { agentOnWhatsApp: true, warning: null };
}

/**
 * Whether the stored delivery is forwarded to Hermes: when a message is
 * routed there, or when the delivery holds neither messages nor receipts
 * (an unrecognised shape, forwarded as before so nothing is silently lost).
 */
export function shouldForwardToHermes(input: {
  routes: InboundRoute[];
  statusCount: number;
}): boolean {
  if (input.routes.includes("hermes")) return true;
  return input.routes.length === 0 && input.statusCount === 0;
}

type JsonObject = Record<string, unknown>;

function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function idOf(value: unknown): string | null {
  return isObject(value) && typeof value.id === "string" ? value.id : null;
}

/**
 * A Meta delivery cut down to the given messages, for Hermes or b2olak:
 * only the messages routed to it (with
 * their senders' contact entries), so a customer's message in the same
 * delivery as the owner's never reaches the personal agent. When nothing
 * needs removing, the original object is returned unchanged. Delivery
 * receipts are dropped from a filtered copy: they belong to the inbox.
 */
export function hermesPayload(
  payload: unknown,
  keepMessageIds: ReadonlySet<string>,
): unknown {
  if (!isObject(payload) || !Array.isArray(payload.entry)) return payload;

  let changed = false;
  const entry = payload.entry.map((item) => {
    if (!isObject(item) || !Array.isArray(item.changes)) return item;
    const changes = item.changes.flatMap((change) => {
      if (!isObject(change) || !isObject(change.value)) return [change];
      const value = change.value;
      const messages = Array.isArray(value.messages) ? value.messages : [];
      const statuses = Array.isArray(value.statuses) ? value.statuses : [];
      const kept = messages.filter((message) => {
        const id = idOf(message);
        return id !== null && keepMessageIds.has(id);
      });
      if (kept.length === messages.length && statuses.length === 0) {
        return [change];
      }
      changed = true;
      if (kept.length === 0) return [];
      const senders = new Set(
        kept.flatMap((message) =>
          isObject(message) && typeof message.from === "string"
            ? [message.from]
            : [],
        ),
      );
      const contacts = Array.isArray(value.contacts)
        ? value.contacts.filter(
            (contact) =>
              isObject(contact) &&
              typeof contact.wa_id === "string" &&
              senders.has(contact.wa_id),
          )
        : undefined;
      const { statuses: _dropped, ...rest } = value;
      return [
        {
          ...change,
          value: {
            ...rest,
            messages: kept,
            ...(contacts ? { contacts } : {}),
          },
        },
      ];
    });
    return { ...item, changes };
  });

  return changed ? { ...payload, entry } : payload;
}
