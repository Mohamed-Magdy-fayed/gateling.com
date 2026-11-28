/**
 * The one Arabic/English page pair that is indexable in both languages
 * (SEO Phase 5H). Everything else on the site is English for SEO.
 *
 * The Arabic page lives at its own URL and always renders Arabic (the proxy pins
 * the locale for it). The English twin is the existing service detail page.
 * Plain constants only, so client code (the language toggle) can import this.
 */
export const AR_CUSTOM_SYSTEMS_PATH = "/ar/custom-systems";
export const EN_CUSTOM_SYSTEMS_PATH = "/services/custom-software-development";

const TWINS: Record<string, { ar?: string; en?: string }> = {
  [AR_CUSTOM_SYSTEMS_PATH]: { en: EN_CUSTOM_SYSTEMS_PATH },
  [EN_CUSTOM_SYSTEMS_PATH]: { ar: AR_CUSTOM_SYSTEMS_PATH },
};

/** Path of the same page in `locale`, or null when the page has no twin. */
export function localeTwinPath(
  pathname: string,
  locale: "ar" | "en",
): string | null {
  return TWINS[pathname]?.[locale] ?? null;
}
