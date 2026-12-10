import { z } from "zod";

import { BOT_MAX_DAYS } from "../lib/bot-slots";

/**
 * Inputs of the booking MCP server. Everything here is typed by a customer
 * into WhatsApp and relayed by a bot, so it is untrusted text: bounded in
 * length, control characters rejected or stripped, nothing interpreted.
 */

const hasControlChars = (value: string) => /\p{Cc}/u.test(value);

/** Keeps newlines and tabs, drops every other control character. */
const stripControlChars = (value: string) => value.replace(/[^\P{Cc}\n\t]/gu, "");

const singleLine = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine((value) => !hasControlChars(value), "No control characters.");

const phone = z
  .string()
  .trim()
  .max(32)
  .regex(/^\+?[\d\s\-().]+$/, "Digits, spaces, dashes and a leading + only.")
  .refine((value) => {
    const digits = value.replace(/\D/g, "").length;
    return digits >= 10 && digits <= 15;
  }, "A phone number has 10 to 15 digits.");

const contact = {
  name: singleLine(255),
  /** The client's WhatsApp number, as they gave it (stored exactly as typed). */
  whatsappPhone: phone,
  businessName: singleLine(255),
  /** What they want to talk about, in their words. */
  need: z.string().trim().min(1).max(1000).transform(stripControlChars),
};

export const listSlotsInput = z.object({
  days: z.number().int().min(1).max(BOT_MAX_DAYS).default(7),
});
export type ListSlotsInput = z.infer<typeof listSlotsInput>;

export const bookConsultationInput = z.object({
  ...contact,
  /** One of the `startsAt` values `list_available_slots` returned. */
  startsAt: z.iso.datetime({ offset: true }),
  locale: z.enum(["en", "ar"]).optional(),
});
export type BookConsultationInput = z.infer<typeof bookConsultationInput>;

export const requestCustomTimeInput = z.object({
  ...contact,
  /** The client's own words, e.g. "Friday after 9pm". At most five. */
  preferredTimes: z
    .array(singleLine(200))
    .min(1)
    .max(5),
});
export type RequestCustomTimeInput = z.infer<typeof requestCustomTimeInput>;
