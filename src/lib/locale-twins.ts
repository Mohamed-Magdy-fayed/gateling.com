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

/**
 * Arabic-only answer pages (SEO overnight 2026-12-15, preview only until the
 * owner approves more indexable Arabic URLs). They have no English twin: they
 * answer Arabic searches that an English page cannot (`docs/seo-research`).
 */
export const AR_ATELIER_SYSTEM_PATH = "/ar/atelier-system";
export const AR_READY_OR_CUSTOM_PATH = "/ar/ready-or-custom-system";

/** Every URL the proxy renders in Arabic regardless of the locale cookie. */
export const AR_PINNED_PATHS: readonly string[] = [
  AR_CUSTOM_SYSTEMS_PATH,
  AR_ATELIER_SYSTEM_PATH,
  AR_READY_OR_CUSTOM_PATH,
];

export function isArabicPinnedPath(pathname: string): boolean {
  return AR_PINNED_PATHS.includes(pathname);
}

const TWINS: Record<string, { ar?: string; en?: string }> = {
  [AR_CUSTOM_SYSTEMS_PATH]: { en: EN_CUSTOM_SYSTEMS_PATH },
  [EN_CUSTOM_SYSTEMS_PATH]: { ar: AR_CUSTOM_SYSTEMS_PATH },
};

/** Path of the same page in `locale`, or null when the page has no twin. */
export function localeTwinPath(
  pathname: string,
  locale: "ar" | "en",
): string | null {
  const twin = TWINS[pathname]?.[locale];
  if (twin) return twin;
  // An Arabic-only page has nothing to refresh into: the proxy keeps it Arabic.
  // Send English readers to the English home page instead.
  if (locale === "en" && isArabicPinnedPath(pathname)) return "/";
  return null;
}
