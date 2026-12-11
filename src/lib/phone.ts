/**
 * The single source of truth for Gateling's public WhatsApp number (E.164).
 *
 * Every public WhatsApp CTA resolves through the `WHATSAPP_NUMBER` system
 * setting (code `00002`) and falls back to this constant. Both the setting's
 * seeded default and the component fallbacks read it from here, so the number
 * can never drift between surfaces again — a previous placeholder
 * (`+201000000000`) shipped to production and every WhatsApp click reached
 * nothing.
 */
export const BUSINESS_WHATSAPP_NUMBER = "+201271741743";

/**
 * Generate a WhatsApp URL with an optional pre-filled message.
 * Used by public landing pages for the floating WhatsApp button.
 */
export function generateWhatsAppUrl(phone: string, message?: string): string {
  const digits = phone.replace(/\D/g, "");
  const base = `https://wa.me/${digits}`;
  if (message) return `${base}?text=${encodeURIComponent(message)}`;
  return base;
}

/** `https://wa.me/…` link for a stored phone (E.164 digits, optional leading +). */
export function toWhatsAppUrl(phone: string | null | undefined): string | null {
  if (!phone?.trim()) return null;
  let digits = phone.replace(/\D/g, "");
  if (!digits) return null;
  if (digits.startsWith("0")) {
    digits = `20${digits.slice(1)}`;
  } else if (digits.length === 10) {
    digits = `20${digits}`;
  }
  return `https://wa.me/${digits}`;
}

/** How many trailing digits identify a phone across formats ("0112 386 2218", "+20 11 2386 2218"). */
export const PHONE_MATCH_DIGITS = 10;

/**
 * The last ten digits of a phone, or null when it has fewer. The one rule the
 * inbox and the WhatsApp booking bot both use to find a lead by phone.
 */
export function phoneMatchTail(phone: string): string | null {
  const digits = phone.replace(/\D/g, "");
  return digits.length < PHONE_MATCH_DIGITS
    ? null
    : digits.slice(-PHONE_MATCH_DIGITS);
}

/** Digits-only key for matching walk-in rental phones to login accounts. */
export function normalizePhoneKey(phone: string | null | undefined): string {
  if (!phone) return "";
  const digits = phone.replace(/\D/g, "");
  if (digits.length >= 10 && digits.startsWith("20")) {
    return digits.slice(2);
  }
  return digits;
}
