/**
 * Single source of truth for the company's public identity: the facts that
 * appear in the footer, in the Organization JSON-LD, and in outbound email.
 *
 * Before this file these lived in a module-private `APP_CONFIG` inside
 * `_layout/footer.tsx`, with `info@gateling.com` re-typed in eight other
 * places. Structured data and the rendered footer must agree — `sameAs` is
 * Google's cross-check that the profiles and the site are the same entity, so
 * a footer link that disagrees with the graph is worse than no link.
 *
 * Every URL here was verified to resolve on 2026-08-14. The previous footer
 * values did not: `youtube.com/@mohamedfayed` returned 404, and Facebook and
 * Instagram pointed at the founder's personal accounts while company pages
 * existed. `github.com/gateling`, suggested in `docs/seo-blueprint.md`, does
 * not exist and is deliberately absent.
 *
 * The site presents only as Gateling: no founder-personal profile is linked
 * anywhere. LinkedIn is the company page. All six profiles were checked to
 * resolve on 2026-12-15.
 */

import { BUSINESS_WHATSAPP_NUMBER } from "@/lib/phone";

/**
 * Company LinkedIn page, checked 2026-12-15 (Gateling, IT Services and IT
 * Consulting). The old `NEXT_PUBLIC_LINKEDIN_COMPANY_URL` pointed at the page's
 * former address (`/company/gateling-solutions`), so it is no longer read.
 */
const linkedinCompanyUrl = "https://www.linkedin.com/company/gateling";

/** Profiles belonging to the company itself. Safe for Organization `sameAs`. */
export const COMPANY_SOCIALS = {
  facebook: "https://www.facebook.com/GatelingSolutions/",
  instagram: "https://www.instagram.com/gatelingsolutions/",
  youtube: "https://www.youtube.com/@gatelingsolutions",
  // Renamed from @gateling_solutions, which no longer resolves (checked 2026-12-15).
  tiktok: "https://www.tiktok.com/@gateling.com",
  x: "https://x.com/gateling",
  linkedin: linkedinCompanyUrl,
} as const;

export const COMPANY = {
  name: "Gateling Solutions",
  email: "info@gateling.com",
  // The phone line and the WhatsApp line are the same number. Defined once in
  // `lib/phone.ts` so a change to one can never leave the other behind.
  phoneDisplay: BUSINESS_WHATSAPP_NUMBER,
  phoneDial: BUSINESS_WHATSAPP_NUMBER,
  /**
   * No street address exists. A remote-first studio should not claim a
   * storefront, and `PostalAddress` is valid with locality + country alone.
   */
  addressLocality: "Cairo",
  addressCountry: "EG",
  ...COMPANY_SOCIALS,
} as const;

/** Ordered for the footer's social row. */
export const COMPANY_SAME_AS: readonly string[] = [
  COMPANY_SOCIALS.facebook,
  COMPANY_SOCIALS.youtube,
  COMPANY_SOCIALS.instagram,
  COMPANY_SOCIALS.tiktok,
  COMPANY_SOCIALS.x,
  COMPANY_SOCIALS.linkedin,
];
