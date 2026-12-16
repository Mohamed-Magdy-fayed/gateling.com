import type { SettingsLabel } from "@/drizzle/schemas/system/settings-table";
import { BUSINESS_WHATSAPP_NUMBER } from "@/lib/phone";

export const DEFAULT_BUSINESS_TIMEZONE = "Africa/Cairo";
export const DEFAULT_CONTACT_EMAIL = "info@gateling.com";
/**
 * Re-exported from the shared constant rather than written out here. This used
 * to be a `+201000000000` placeholder that shipped to production, so the number
 * now has exactly one definition — see `BUSINESS_WHATSAPP_NUMBER`.
 */
export const DEFAULT_WHATSAPP_NUMBER = BUSINESS_WHATSAPP_NUMBER;

export const DEFAULT_BOOKING_WINDOW_START = "19:00";
export const DEFAULT_BOOKING_WINDOW_END = "23:00";
export const DEFAULT_BOOKING_SLOT_MINUTES = 30;
export const DEFAULT_BOOKING_MIN_NOTICE_HOURS = 4;
export const DEFAULT_BOOKING_MAX_DAYS_AHEAD = 14;
export const DEFAULT_BOOKING_BOT_SLOTS_PER_DAY = 3;
export const DEFAULT_AGENT_CALLS_PER_SENDER_DAILY = 40;
export const DEFAULT_AGENT_CALLS_GLOBAL_DAILY = 900;
export const DEFAULT_AGENT_STRIKES_BEFORE_MUTE = 3;
/**
 * Seconds a model reply may take before the customer gets the "still working
 * on it" notice. 20 s leaves room for a reply with some thinking; 0 turns the
 * notice off.
 */
export const DEFAULT_AGENT_BUSY_NOTICE_SECONDS = 20;

export const DEFAULT_MEETINGS_API_URL = "https://meetings.gateling.com";

export const SYSTEM_SETTING_CODE = {
  CONTACT_EMAIL: "00001",
  WHATSAPP_NUMBER: "00002",
  BUSINESS_TIMEZONE: "00003",
  FACEBOOK_PIXEL_ID: "00004",
  BOOKING_ENABLED: "00005",
  BOOKING_WINDOW_START: "00006",
  BOOKING_WINDOW_END: "00007",
  BOOKING_SLOT_MINUTES: "00008",
  BOOKING_MIN_NOTICE_HOURS: "00009",
  BOOKING_MAX_DAYS_AHEAD: "00010",
  BOOKING_MEETING_LINK: "00011",
  GA4_MEASUREMENT_ID: "00012",
  WAPILOT_INSTANCE_ID: "00013",
  WAPILOT_API_TOKEN: "00014",
  WAPILOT_WEBHOOK_SECRET: "00015",
  CHAT_WIDGET_ENABLED: "00016",
  SALES_DAILY_NEW_QUEUE_CAP: "00017",
  MEETINGS_API_URL: "00018",
  MEETINGS_API_KEY: "00019",
  MEETINGS_WEBHOOK_SECRET: "00020",
  SALES_SPRINT_START: "00021",
  BOOKING_BOT_SLOTS_PER_DAY: "00022",
  AGENT_CALLS_PER_SENDER_DAILY: "00023",
  AGENT_CALLS_GLOBAL_DAILY: "00024",
  AGENT_STRIKES_BEFORE_MUTE: "00025",
  AGENT_WHATSAPP_ENABLED: "00026",
  AGENT_BUSY_NOTICE_SECONDS: "00027",
  AGENT_TOWER_URL: "00028",
  AGENT_TOWER_SITE_KEY: "00029",
  AGENT_TOWER_ADMIN_KEY: "00030",
} as const;

export type SystemSettingCode =
  (typeof SYSTEM_SETTING_CODE)[keyof typeof SYSTEM_SETTING_CODE];

export const SYSTEM_SETTING_CODES: SystemSettingCode[] = [
  SYSTEM_SETTING_CODE.CONTACT_EMAIL,
  SYSTEM_SETTING_CODE.WHATSAPP_NUMBER,
  SYSTEM_SETTING_CODE.BUSINESS_TIMEZONE,
  SYSTEM_SETTING_CODE.FACEBOOK_PIXEL_ID,
  SYSTEM_SETTING_CODE.BOOKING_ENABLED,
  SYSTEM_SETTING_CODE.BOOKING_WINDOW_START,
  SYSTEM_SETTING_CODE.BOOKING_WINDOW_END,
  SYSTEM_SETTING_CODE.BOOKING_SLOT_MINUTES,
  SYSTEM_SETTING_CODE.BOOKING_MIN_NOTICE_HOURS,
  SYSTEM_SETTING_CODE.BOOKING_MAX_DAYS_AHEAD,
  SYSTEM_SETTING_CODE.BOOKING_MEETING_LINK,
  SYSTEM_SETTING_CODE.GA4_MEASUREMENT_ID,
  SYSTEM_SETTING_CODE.WAPILOT_INSTANCE_ID,
  SYSTEM_SETTING_CODE.WAPILOT_API_TOKEN,
  SYSTEM_SETTING_CODE.WAPILOT_WEBHOOK_SECRET,
  SYSTEM_SETTING_CODE.CHAT_WIDGET_ENABLED,
  SYSTEM_SETTING_CODE.SALES_DAILY_NEW_QUEUE_CAP,
  SYSTEM_SETTING_CODE.MEETINGS_API_URL,
  SYSTEM_SETTING_CODE.MEETINGS_API_KEY,
  SYSTEM_SETTING_CODE.MEETINGS_WEBHOOK_SECRET,
  SYSTEM_SETTING_CODE.SALES_SPRINT_START,
  SYSTEM_SETTING_CODE.BOOKING_BOT_SLOTS_PER_DAY,
  SYSTEM_SETTING_CODE.AGENT_CALLS_PER_SENDER_DAILY,
  SYSTEM_SETTING_CODE.AGENT_CALLS_GLOBAL_DAILY,
  SYSTEM_SETTING_CODE.AGENT_STRIKES_BEFORE_MUTE,
  SYSTEM_SETTING_CODE.AGENT_WHATSAPP_ENABLED,
  SYSTEM_SETTING_CODE.AGENT_BUSY_NOTICE_SECONDS,
  SYSTEM_SETTING_CODE.AGENT_TOWER_URL,
  SYSTEM_SETTING_CODE.AGENT_TOWER_SITE_KEY,
  SYSTEM_SETTING_CODE.AGENT_TOWER_ADMIN_KEY,
];

export type SystemSettingDefinition = {
  code: SystemSettingCode;
  label: SettingsLabel;
  nameKey:
    | "settingName00001"
    | "settingName00002"
    | "settingName00003"
    | "settingName00004"
    | "settingName00005"
    | "settingName00006"
    | "settingName00007"
    | "settingName00008"
    | "settingName00009"
    | "settingName00010"
    | "settingName00011"
    | "settingName00012"
    | "settingName00013"
    | "settingName00014"
    | "settingName00015"
    | "settingName00016"
    | "settingName00017"
    | "settingName00018"
    | "settingName00019"
    | "settingName00020"
    | "settingName00021"
    | "settingName00022"
    | "settingName00023"
    | "settingName00024"
    | "settingName00025"
    | "settingName00026"
    | "settingName00027"
    | "settingName00028"
    | "settingName00029"
    | "settingName00030";
  descriptionKey:
    | "settingDesc00001"
    | "settingDesc00002"
    | "settingDesc00003"
    | "settingDesc00004"
    | "settingDesc00005"
    | "settingDesc00006"
    | "settingDesc00007"
    | "settingDesc00008"
    | "settingDesc00009"
    | "settingDesc00010"
    | "settingDesc00011"
    | "settingDesc00012"
    | "settingDesc00013"
    | "settingDesc00014"
    | "settingDesc00015"
    | "settingDesc00016"
    | "settingDesc00017"
    | "settingDesc00018"
    | "settingDesc00019"
    | "settingDesc00020"
    | "settingDesc00021"
    | "settingDesc00022"
    | "settingDesc00023"
    | "settingDesc00024"
    | "settingDesc00025"
    | "settingDesc00026"
    | "settingDesc00027"
    | "settingDesc00028"
    | "settingDesc00029"
    | "settingDesc00030";
  descriptionEn: string;
  /**
   * A credential for another system (API token, webhook secret). Never
   * returned to a browser once set: the grid reports only whether a value
   * exists, search skips its value, and saving replaces it wholesale — an
   * admin who needs to see one again rotates it on the issuing system.
   */
  isSecret?: boolean;
  /**
   * Stored encrypted (settings/server/secret-box.ts) because the server must
   * read it back to send it on, so a one-way hash cannot work. Implies a secret.
   */
  encryptAtRest?: boolean;
  editable: {
    isActive?: boolean;
    value?: boolean;
    amount?: boolean;
  };
  seed: {
    isActive: boolean | null;
    value?: string | null;
    amount?: number | null;
  };
  /** Optional extra validation for `value`, beyond the generic max-length check. */
  validateValue?: (value: string) => boolean;
};

/**
 * https only, except a Meetings instance on this machine for local development.
 * The API key travels in a header to whatever host this says, so a plaintext
 * non-local URL must never be accepted. (A copy of the block's own check —
 * `@/integrations/meetings` is server-only and this registry is shared with
 * the browser.)
 */
export function isAllowedMeetingsApiUrl(value: string): boolean {
  try {
    const url = new URL(value);
    if (url.protocol === "https:") return true;
    return (
      url.protocol === "http:" &&
      (url.hostname === "localhost" || url.hostname === "127.0.0.1")
    );
  } catch {
    return false;
  }
}

/** A real calendar date written as `YYYY-MM-DD` (rejects `2026-02-30`). */
export function isSprintStartDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(y, m - 1, d));
  return (
    date.getUTCFullYear() === y &&
    date.getUTCMonth() === m - 1 &&
    date.getUTCDate() === d
  );
}

export const SYSTEM_SETTINGS: SystemSettingDefinition[] = [
  {
    code: SYSTEM_SETTING_CODE.CONTACT_EMAIL,
    label: "integration",
    nameKey: "settingName00001",
    descriptionKey: "settingDesc00001",
    descriptionEn: "Email address displayed on the public contact page.",
    editable: { value: true },
    seed: { isActive: true, value: DEFAULT_CONTACT_EMAIL },
  },
  {
    code: SYSTEM_SETTING_CODE.WHATSAPP_NUMBER,
    label: "integration",
    nameKey: "settingName00002",
    descriptionKey: "settingDesc00002",
    descriptionEn:
      "WhatsApp number for the floating contact button (E.164 format, e.g. +201001234567).",
    editable: { isActive: true, value: true },
    seed: { isActive: true, value: DEFAULT_WHATSAPP_NUMBER },
  },
  {
    code: SYSTEM_SETTING_CODE.BUSINESS_TIMEZONE,
    label: "integration",
    nameKey: "settingName00003",
    descriptionKey: "settingDesc00003",
    descriptionEn:
      "IANA timezone used for date display across the admin dashboard.",
    editable: { isActive: true, value: true },
    seed: { isActive: true, value: DEFAULT_BUSINESS_TIMEZONE },
  },
  {
    code: SYSTEM_SETTING_CODE.FACEBOOK_PIXEL_ID,
    label: "integration",
    nameKey: "settingName00004",
    descriptionKey: "settingDesc00004",
    descriptionEn:
      "Facebook Pixel ID for conversion tracking and retargeting on Meta platforms.",
    editable: { isActive: true, value: true },
    seed: { isActive: false, value: null },
  },
  {
    code: SYSTEM_SETTING_CODE.BOOKING_ENABLED,
    label: "policy",
    nameKey: "settingName00005",
    descriptionKey: "settingDesc00005",
    descriptionEn:
      "Enables the public book-a-call page. When inactive, customers cannot book or request calls.",
    editable: { isActive: true },
    seed: { isActive: true },
  },
  {
    code: SYSTEM_SETTING_CODE.BOOKING_WINDOW_START,
    label: "policy",
    nameKey: "settingName00006",
    descriptionKey: "settingDesc00006",
    descriptionEn:
      "Daily start of the bookable window, 24h HH:mm in the business timezone (e.g. 19:00).",
    editable: { value: true },
    seed: { isActive: true, value: DEFAULT_BOOKING_WINDOW_START },
  },
  {
    code: SYSTEM_SETTING_CODE.BOOKING_WINDOW_END,
    label: "policy",
    nameKey: "settingName00007",
    descriptionKey: "settingDesc00007",
    descriptionEn:
      "Daily end of the bookable window, 24h HH:mm in the business timezone (e.g. 23:00).",
    editable: { value: true },
    seed: { isActive: true, value: DEFAULT_BOOKING_WINDOW_END },
  },
  {
    code: SYSTEM_SETTING_CODE.BOOKING_SLOT_MINUTES,
    label: "policy",
    nameKey: "settingName00008",
    descriptionKey: "settingDesc00008",
    descriptionEn: "Length of each bookable call slot, in minutes.",
    editable: { amount: true },
    seed: { isActive: true, amount: DEFAULT_BOOKING_SLOT_MINUTES },
  },
  {
    code: SYSTEM_SETTING_CODE.BOOKING_MIN_NOTICE_HOURS,
    label: "policy",
    nameKey: "settingName00009",
    descriptionKey: "settingDesc00009",
    descriptionEn:
      "Minimum notice in hours before a slot can be booked (hides slots that start too soon).",
    editable: { amount: true },
    seed: { isActive: true, amount: DEFAULT_BOOKING_MIN_NOTICE_HOURS },
  },
  {
    code: SYSTEM_SETTING_CODE.BOOKING_MAX_DAYS_AHEAD,
    label: "policy",
    nameKey: "settingName00010",
    descriptionKey: "settingDesc00010",
    descriptionEn: "How many days into the future customers can book.",
    editable: { amount: true },
    seed: { isActive: true, amount: DEFAULT_BOOKING_MAX_DAYS_AHEAD },
  },
  {
    code: SYSTEM_SETTING_CODE.BOOKING_MEETING_LINK,
    label: "integration",
    nameKey: "settingName00011",
    descriptionKey: "settingDesc00011",
    descriptionEn:
      "Static meeting room URL (Google Meet/Zoom) included in booking confirmation emails.",
    editable: { isActive: true, value: true },
    seed: { isActive: false, value: null },
    validateValue: (value) => /^https:\/\//i.test(value),
  },
  {
    code: SYSTEM_SETTING_CODE.GA4_MEASUREMENT_ID,
    label: "integration",
    nameKey: "settingName00012",
    descriptionKey: "settingDesc00012",
    descriptionEn:
      "Google Analytics 4 Measurement ID for site analytics and conversion tracking (format: G-XXXXXXXXXX).",
    editable: { isActive: true, value: true },
    seed: { isActive: false, value: null },
    validateValue: (value) => /^G-[A-Z0-9]+$/i.test(value),
  },
  {
    code: SYSTEM_SETTING_CODE.WAPILOT_INSTANCE_ID,
    label: "integration",
    nameKey: "settingName00013",
    descriptionKey: "settingDesc00013",
    descriptionEn:
      "WaPilot instance ID used to send website chat messages over WhatsApp.",
    editable: { isActive: true, value: true },
    seed: { isActive: false, value: null },
  },
  {
    code: SYSTEM_SETTING_CODE.WAPILOT_API_TOKEN,
    label: "integration",
    nameKey: "settingName00014",
    descriptionKey: "settingDesc00014",
    descriptionEn: "WaPilot API token used to authenticate send requests.",
    isSecret: true,
    editable: { isActive: true, value: true },
    seed: { isActive: false, value: null },
  },
  {
    code: SYSTEM_SETTING_CODE.WAPILOT_WEBHOOK_SECRET,
    label: "integration",
    nameKey: "settingName00015",
    descriptionKey: "settingDesc00015",
    descriptionEn:
      "Shared secret appended to the WaPilot webhook URL (?secret=...) to authenticate incoming replies.",
    isSecret: true,
    editable: { isActive: true, value: true },
    seed: { isActive: false, value: null },
  },
  {
    code: SYSTEM_SETTING_CODE.CHAT_WIDGET_ENABLED,
    label: "policy",
    nameKey: "settingName00016",
    descriptionKey: "settingDesc00016",
    descriptionEn:
      "Enables the on-site WhatsApp chat widget. When inactive, the floating button falls back to a wa.me link.",
    editable: { isActive: true },
    seed: { isActive: false },
  },
  {
    code: SYSTEM_SETTING_CODE.SALES_DAILY_NEW_QUEUE_CAP,
    label: "policy",
    nameKey: "settingName00017",
    descriptionKey: "settingDesc00017",
    descriptionEn:
      "How many fresh prospects the Today's Work new-dial queue shows per day. An uncapped list gets ignored; a short one gets worked.",
    editable: { amount: true },
    seed: { isActive: true, amount: 10 },
  },
  // Gateling Meetings (docs/meetings-integration.md). The key and secret are
  // issued together on meetings.gateling.com/settings/integrations and pasted
  // here — no environment variables, no redeploy. Presence of the key is what
  // turns the integration on, so `isActive` is not editable.
  {
    code: SYSTEM_SETTING_CODE.MEETINGS_API_URL,
    label: "integration",
    nameKey: "settingName00018",
    descriptionKey: "settingDesc00018",
    descriptionEn:
      "Base URL of the Gateling Meetings instance this site creates rooms on. https only; http is accepted for localhost during local development.",
    editable: { value: true },
    seed: { isActive: true, value: DEFAULT_MEETINGS_API_URL },
    validateValue: isAllowedMeetingsApiUrl,
  },
  {
    code: SYSTEM_SETTING_CODE.MEETINGS_API_KEY,
    label: "integration",
    nameKey: "settingName00019",
    descriptionKey: "settingDesc00019",
    descriptionEn:
      "API key issued on meetings.gateling.com/settings/integrations. Stored, never shown again; paste a new one to replace it, clear it to disconnect.",
    isSecret: true,
    editable: { value: true },
    seed: { isActive: true, value: null },
  },
  {
    code: SYSTEM_SETTING_CODE.MEETINGS_WEBHOOK_SECRET,
    label: "integration",
    nameKey: "settingName00020",
    descriptionKey: "settingDesc00020",
    descriptionEn:
      "Webhook secret issued with the API key; verifies room-ended deliveries to /api/meetings-webhook. Until it is set, deliveries are answered 503 and retried.",
    isSecret: true,
    editable: { value: true },
    seed: { isActive: true, value: null },
  },
  // Day 1 of the current sales sprint (docs/designs/distributor-offer-sell-first.md).
  // The dashboard scorecard counts only activities logged from this local day
  // on, so seeded history and pre-sprint work count toward nothing.
  {
    code: SYSTEM_SETTING_CODE.SALES_SPRINT_START,
    label: "policy",
    nameKey: "settingName00021",
    descriptionKey: "settingDesc00021",
    descriptionEn:
      "Day 1 of the current sales sprint, as YYYY-MM-DD in the business timezone. The dashboard scorecard counts only activities logged from that day for 14 days.",
    editable: { value: true },
    seed: { isActive: true, value: null },
    validateValue: isSprintStartDate,
  },
  // The WhatsApp booking bot (bookings/server/bot-service.ts) is shown at most this many
  // open slots per day, so the owner's whole free calendar is never exposed.
  {
    code: SYSTEM_SETTING_CODE.BOOKING_BOT_SLOTS_PER_DAY,
    label: "policy",
    nameKey: "settingName00022",
    descriptionKey: "settingDesc00022",
    descriptionEn:
      "The most open consultation slots per day the WhatsApp booking bot may offer (earliest first). The bot never sees more.",
    editable: { amount: true },
    seed: { isActive: true, amount: DEFAULT_BOOKING_BOT_SLOTS_PER_DAY },
  },
  // Spend limits of the in-app customer agent (features/system/agent/lib/limits.ts).
  // Counted per business-timezone day; the free OpenRouter tier is about
  // 1,000 requests a day, so the global default stays under it.
  {
    code: SYSTEM_SETTING_CODE.AGENT_CALLS_PER_SENDER_DAILY,
    label: "policy",
    nameKey: "settingName00023",
    descriptionKey: "settingDesc00023",
    descriptionEn:
      "The most AI replies one customer (WhatsApp number or website visitor) can get per day. Past it they receive a fixed 'leave your details' reply.",
    editable: { amount: true },
    seed: { isActive: true, amount: DEFAULT_AGENT_CALLS_PER_SENDER_DAILY },
  },
  {
    code: SYSTEM_SETTING_CODE.AGENT_CALLS_GLOBAL_DAILY,
    label: "policy",
    nameKey: "settingName00024",
    descriptionKey: "settingDesc00024",
    descriptionEn:
      "The most AI model requests the customer agent may make per day across all customers (OpenRouter's free tier is about 1,000). Past it everyone receives the fixed reply until tomorrow.",
    editable: { amount: true },
    seed: { isActive: true, amount: DEFAULT_AGENT_CALLS_GLOBAL_DAILY },
  },
  {
    code: SYSTEM_SETTING_CODE.AGENT_STRIKES_BEFORE_MUTE,
    label: "policy",
    nameKey: "settingName00025",
    descriptionKey: "settingDesc00025",
    descriptionEn:
      "How many junk messages (gibberish or abuse) a sender may send before the agent ignores them for 24 hours.",
    editable: { amount: true },
    seed: { isActive: true, amount: DEFAULT_AGENT_STRIKES_BEFORE_MUTE },
  },
  // The switch for the customer agent on WhatsApp (ADR-0013). Active (and
  // when the row is missing): customers on the business number are answered
  // by the in-app agent and only the owner's own number goes to Hermes.
  // Inactive: every AI-owned WhatsApp delivery is forwarded to Hermes as
  // before increment 4.
  {
    code: SYSTEM_SETTING_CODE.AGENT_WHATSAPP_ENABLED,
    label: "policy",
    nameKey: "settingName00026",
    descriptionKey: "settingDesc00026",
    descriptionEn:
      "When active, the AI agent answers customers who message the business WhatsApp number. When inactive, their messages are forwarded to Hermes instead. Your own number always goes to Hermes.",
    editable: { isActive: true },
    seed: { isActive: true },
  },
  {
    code: SYSTEM_SETTING_CODE.AGENT_BUSY_NOTICE_SECONDS,
    label: "policy",
    nameKey: "settingName00027",
    descriptionKey: "settingDesc00027",
    descriptionEn:
      'Seconds the AI may take on a reply before the customer gets the "still working on it" message. 0 turns that message off.',
    editable: { amount: true },
    seed: { isActive: true, amount: DEFAULT_AGENT_BUSY_NOTICE_SECONDS },
  },
  {
    code: SYSTEM_SETTING_CODE.AGENT_TOWER_URL,
    label: "integration",
    nameKey: "settingName00028",
    descriptionKey: "settingDesc00028",
    descriptionEn:
      "Address of the agent tower on the owner's PC (its tunnel). When active and its keys are set, the site AI answers through the tower; otherwise it calls OpenRouter directly.",
    editable: { isActive: true, value: true },
    seed: { isActive: false, value: null },
    validateValue: isAllowedMeetingsApiUrl,
  },
  {
    code: SYSTEM_SETTING_CODE.AGENT_TOWER_SITE_KEY,
    label: "integration",
    nameKey: "settingName00029",
    descriptionKey: "settingDesc00029",
    descriptionEn:
      "The tower's site key, sent with every customer message. Stored encrypted, never shown again. Rotate it from the AI monitor page.",
    isSecret: true,
    encryptAtRest: true,
    editable: { value: true },
    seed: { isActive: true, value: null },
  },
  {
    code: SYSTEM_SETTING_CODE.AGENT_TOWER_ADMIN_KEY,
    label: "integration",
    nameKey: "settingName00030",
    descriptionKey: "settingDesc00030",
    descriptionEn:
      "The tower's admin key, used for the AI monitor and to rotate the keys. Stored encrypted, never shown again.",
    isSecret: true,
    encryptAtRest: true,
    editable: { value: true },
    seed: { isActive: true, value: null },
  },
];

export const SECRET_SYSTEM_SETTING_CODES: SystemSettingCode[] =
  SYSTEM_SETTINGS.filter((def) => def.isSecret).map((def) => def.code);

export function isSecretSystemSetting(code: string): boolean {
  return getSystemSettingDefinition(code)?.isSecret === true;
}

export function getSystemSettingDefinition(
  code: string,
): SystemSettingDefinition | undefined {
  return SYSTEM_SETTINGS.find((row) => row.code === code);
}

export function isSystemSettingCode(code: string): code is SystemSettingCode {
  return SYSTEM_SETTING_CODES.includes(code as SystemSettingCode);
}

export const LEGACY_SETTING_CODE_VALUES: string[] = [];
