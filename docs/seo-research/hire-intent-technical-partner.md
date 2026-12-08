# SEO research: hire-intent, small and mid-size businesses looking for a technical partner

Run: 2026-11-28 · Market: EG · Languages: ar, en · Tier: M (trimmed) · Fidelity: **reduced** (no Keyword Planner, no Search Console, no social-platform search; see the end)
Raw captures: `.seo-research/hire-intent-technical-partner/2026-11-28/raw/` (local only: 2 autocomplete files, 1 Trends file, 15 SERPs, 8 pages)
Sources and dates: Google suggest endpoint, Google Trends (geo EG, relative 0-100 index per chart), Google SERPs on google.com.eg with `gl=eg&pws=0`, all captured 2026-11-28 through the `seo-browser` worker.

## Decisions for the owner

1. **Arabic-page decision (open since 2026-11-26): recommend YES, but small.** Every one of the 15 SERPs we captured for hire-intent in Egypt is Arabic or marketplace-driven for Egyptian buyers, and the solo developers who rank for the exact buyer phrasing do it with Arabic service pages (`abdullahmagdy.com` ranks #3 for `مبرمج يعمل سيستم لشركتي`). English-only SEO cannot reach this buyer.
   - **Scope:** one indexable Arabic landing page (plus its English twin), self-canonical, `hreflang` pair, `lang="ar" dir="rtl"`. **Not** the full `/ar/*` locale tree (the L-tier job in `seo-program.md`).
   - **This reverses one settled decision.** `seo-program.md` (Phase 1.5, decision 2) says the Arabic tree is `noindex` with an English canonical. That is right for the app's translated pages, wrong for this page. The one page must be indexable. Amend the standing rule in the same change as the page.
2. **Add Nafezly (`نفذلي`) to Line A's marketplace list.** It appears as a "Breakout" or rising related query on four of the five freelance terms in Trends, and a `nafezly.com` project post ranks #6 for `مبرمج يعمل سيستم لشركتي`. `focus.md` names only Mostaql, Khamsat and Upwork.
3. **Owner answers (2026-11-28):**
   - **No published price.** Mohamed won't quote a price before hearing the customer's request. Pages and profiles answer the cost question with "it depends on what you need; tell us and we'll quote", and push for the free first call. No EGP ranges anywhere.
   - **Screenshots:** use the ones already in the published case study (`/work/atelier-alaa-el-kasry`). More can be taken from the live system with the owner's admin account.
   - **Claims confirmed:** the case study's "70% admin time saved", "0 double-bookings" and "2 branches" can all be quoted.
   - **Real usage, read from Alaa El-Kasry's live dashboard (29 Nov 2025 - 28 Nov 2026, all branches):** 1,478 reservations; EGP 1.44M in customer payments recorded through the system; 1,312 new customer profiles (1,525 in total); 132 dresses tracked across rental, cleaning and tailoring; 3 staff accounts; 4.8% cancellation rate; outstanding and overdue balances tracked per reservation (EGP 49.7k across 91 open reservations). Quotable form: "سيستم بيدير أكتر من ١٤٠٠ حجز في السنة و١٫٤ مليون جنيه تحصيلات لأتيليه بفرعين" / "runs 1,400+ reservations and EGP 1.4M in payments a year for a two-branch atelier".
   - **Do not quote** the dashboard's "+2195% vs previous period" (the previous period was before the system went live, so it measures adoption, not business growth), or its net profit (expenses are only partly logged in the system). Never publish customer names or phone numbers from the dashboard.

## Headline

Hire-intent searching in Egypt splits in two. People who write the need in their own words (`مبرمج يعمل سيستم لشركتي`, `عايز حد يعملي برنامج`, `مطلوب شريك تقني`) get **no autocomplete at all** and a SERP made of Mostaql and Nafezly project posts, Facebook groups and a few solo-developer pages. That demand is real but it lives on marketplaces and in Facebook groups (a group named `عايز سيستم` has 100.7k followers), and it is the weakest SEO surface but the one where we can rank. People who search the *category* (`شركة برمجة في مصر`, 10 autocomplete suggestions) meet ads, a map pack, directories and "top 15 companies" listicles: unwinnable for one person today. English hire-intent for Egypt is served by directories (Clutch, Sortlist, The Manifest) and by Western agencies, and fits Upwork more than SEO. First win: one Arabic page for `سيستم مخصص لشركتك`, written from real client proof, backed by a Mostaql/Nafezly profile that uses the same words.

## Keyword map

Opportunity score = Σ (factor 1-5 × weight) per `keyword-research-methods.md`; max 45. Demand is relative and thin: Keyword Planner was not run, so no cluster has a volume.

| # | Cluster (primary phrase) | Lang | Variants for the page | Intent / page type (SERP evidence) | Demand (source, date) | Social 0-3 | AI Overview | Score | Target URL |
|---|---|---|---|---|---|---|---|---|---|
| 1 | `سيستم مخصص لشركتك` / `برمجة سيستم لشركتي` | ar | `مبرمج يعمل سيستم لشركتي`, `عايز أعمل سيستم لشركتي`, `بناء سيستم لادارة الشركات`, `برمجة أنظمة مخصصة للشركات`, `سيستم CRM` | Transactional, solo-dev and small-vendor service pages + marketplace project posts + FB groups (SERP 5) | Autocomplete empty for all 6 sentence-style probes (2026-11-28); Trends `سيستم` avg 76 over 12 months but polluted by insurance/FIFA news | 3 | Yes, AR: "use freelance platforms or contact developers" | 34 | **New** `/ar/custom-systems` (slug TBD, short English slug) |
| 2 | `شريك تقني` | ar | `مطلوب شريك تقني`, `ابحث عن شريك تقني` | Mixed: founders seeking an equity CTO (FB posts, X, classifieds) vs companies seeking a vendor (SERP 7) | Autocomplete: 3 suggestions (2026-11-28) | 3 | Yes, AR: how to find a technical co-founder | 28 | Section + FAQ on the #1 page. No own page. |
| 3 | `تطوير برمجيات حسب الطلب` | ar | `تطوير برمجيات للشركات`, `برمجة مخصصة` | Commercial B2B vendor pages, some foreign (scnsoft, teksoft.it), plus Quora (SERP 9) | Autocomplete empty (2026-11-28) | 0 | Yes, AR, generic | 25 | Secondary phrase on #1; and `/services/custom-software-development` (EN) |
| 4 | `technical partner for small business` | en | `technology partner for SMEs`, `tech partner for startups` | Informational "how to choose" blogs and one vendor homepage (`sideco.ai`) (SERP 14) | Autocomplete empty for the 3 EN hire-intent seeds (2026-11-28) | 1 | Yes, EN | 23 | Home (rewrite hero) + `/services` |
| 5 | `fractional CTO` (Egypt/EGP angle) | en | `fractional CTO cost`, `part-time CTO` | Informational, Western sources and Reddit (SERP 12) | Autocomplete: 10 suggestions; `fractional cto egypt`: none (2026-11-28) | 1 | Yes, USD figures ($4,000+ per month) | 22 | Later: one article with EGP pricing (open gap) |

## Clusters dropped and why

| Cluster | Reason |
|---|---|
| `شركة برمجة في مصر` (+ `افضل`, `تطبيقات`, `مواقع`) | Highest demand in the set (10 autocomplete suggestions each) but unwinnable now: 4 ads on the head term, map pack, yellowpages and ~8 "top 15 companies" listicles written by agencies about themselves. A single-founder site is the wrong source type. Revisit after a Google Business Profile and real reviews. |
| `software development companies in egypt`, `outsource software development egypt` | Directories (Sortlist, The Manifest, Clutch, Tamtam) and offshore shops. Action is to get listed, not to rank. |
| `مبرمج فريلانسر مصر`, `hire freelance web developer egypt` | Page 1 is Freelancer.com, Upwork, Behance, Wuzzuf and Bayt: marketplaces and job boards. Action is the marketplace profile (Line A channel 1). |
| `عمل موقع الكتروني لشركة` | DIY intent: Canva, GoDaddy, Odoo, Wuilt. Low value. Its PAA cost questions are reused as FAQ on #1. |
| `fractional cto egypt`, `build internal tool for small business`, `hire a developer for my business` | No autocomplete and no demand signal. |

## Per cluster: what the ranking pages do

**#1 `سيستم مخصص لشركتك`**
- *Who ranks (SERP 5, 2026-11-28):* Mostaql project, 2 FB posts, FB group `عايز سيستم`, `abdullahmagdy.com` (#3), `serv5.com`, Nafezly project, `houstream.com` (Meta Misr), `ziadsherif.com`, `plankit.net`. Google auto-corrected `لشركتي` to `لشركتك`, so write `لشركتك` in the title.
- *Table stakes (from the 4 solo/small pages captured):* H1 with the exact phrase; scope list (sales, CRM, orders, invoices); portfolio with named systems; FAQ (what is it, mobile and desktop, data security, can it grow); a contact path in the first screen. `abdullahmagdy.com` also ships `Service` + `FAQPage` JSON-LD.
- *Differentiators:* `ziadsherif.com` shows hard numbers (30k+ users, 8 systems); `plankit.net` shows a 30-minute diagnostic call and an 8-week timeline.
- *Open gaps:* **no captured page shows a price** (abdullahmagdy: none; Ziad: none; PlanKit: none; Meta Misr: none) while the AR AI Overview quotes EGP bands. A real EGP range from a real developer is the gap. Also missing: a founder-led "technical partner" model (you own the tech side) in Egyptian dialect, and a case study in business terms.
- *Winnability:* good. Two of the top 9 are individual developers, three are marketplace posts, and no ads were seen. Weakness to beat: `abdullahmagdy.com` is the one to outdo (Laravel, 12 years, 350 projects claimed).

**#2 `شريك تقني`:** the SERP is mostly Facebook posts less than 3 weeks old, one X account, classifieds. Most are *equity* offers (a founder wants a CTO). Paid-vendor intent is a minority. Don't write a page for it: answer it in a section ("شريك تقني مقابل مبرمج مستقل"), and answer these posts directly (Line A channel 3).

**#4 `technical partner for small business`:** `sideco.ai`, a one-page homepage, ranks #1 with no JSON-LD and no meta description. So an English home hero rewrite can compete without a new page. Other results are IT-managed-service blogs (US/EU): do not copy that angle.

**Gulf signal (not researched):** Trends rising queries include `شركة برمجة في السعودية +60%` and `افضل شركة تصميم مواقع في السعودية +160%`. Gulf phrasing is a different run.

## Page briefs

**Brief 1: `/ar/custom-systems` (Arabic, new)**
- Target: `سيستم مخصص لشركتك`; secondary `برمجة سيستم لشركتي`, `شريك تقني`, `تطوير برمجيات حسب الطلب`.
- Title (proposal): `سيستم مخصص لشركتك | مبرمج وشريك تقني في مصر | Gateling`. H1: `سيستم مخصص لشركتك، من مبرمج يفهم شغلك`.
- Outline: what you get (scope list); how it works (discovery call, 6-12 weeks, from the homepage); proof (Atelier Alaa El-Kasry, the Lavida Jungle Play Cafe case, real screenshots and the year-one usage numbers above); cost section with no price ("السعر بيتحدد بعد ما نسمع طلبك", plus the free first call); "شريك تقني مش مجرد مبرمج" (we own the tech side); FAQ from real PAA: `كم تكلفة إنشاء تطبيق في مصر`, `كم يكلف إنشاء موقع إلكتروني`, `ازاي اعمل سيستم لشركتي`, `هل بيانات الشركة آمنة`.
- Register: Egyptian-leaning professional Arabic, reviewed by Mohamed on a real phone; no machine translation.
- Structured data: `Service`, `FAQPage`, `BreadcrumbList`, link `provider` to the existing Organization `@id`.
- Conversion: WhatsApp button + "احجز مكالمة" above the fold on mobile.
- Internal links: in from the home hero and `/services`; out to the 3 case studies. `hreflang` pair with the English `/services/custom-software-development`.
- Not to do: no fake client counts, no keyword-stuffed variants, no Gulf or SAR pricing.

## Page audits

**`gateling.com/` (EN)**
- Pass: `Organization` + `WebSite` schema; real proof ("10+ systems shipped", named testimonials with Arabic quotes); phone, email and a call CTA.
- Weak: H1 `Custom software that works the way your business works` fits `custom software` but never says "technical partner" or "we own the tech side"; no price signal.
- Fail: no Arabic page that can be indexed, so none of the cluster #1 phrases can match.

**`gateling.com/services` (EN)**
- Pass: 7 `Service` entities with JSON-LD; clear service cards.
- Weak: no prices, no FAQ block, no `FAQPage` schema; the Custom Software card is the closest to cluster #1 but has no buyer-language phrasing.
- Fix order: (1) Arabic page, (2) hero wording, (3) FAQ in both languages that answers the cost question without a price (quote after hearing the request).

## What this means for Line A

**Channel evidence:** the research supports `focus.md`'s channel order. The searches that match "I need someone to build me a system" resolve to Mostaql and Nafezly project posts and Facebook groups (`مليون مبرمج مصري`, `عايز سيستم`, `مبرمجين فريلانسر`) with posts days old. Nothing on Google replaces those for the next 3-6 months. Trends (12-month averages, one chart each): `مستقل` 80, `upwork` 55, `mostaql` 9, `khamsat` 8, so Mostaql and Khamsat are small brand-search surfaces; being listed there matters more than being searched for.

**Suggested wording (draft; Mohamed to adjust voice)**
- gateling.com hero, EN: "Your technical partner. We build the system your business runs on, and we own the tech side so you don't have to." Sub: "Custom systems, automation and web apps for small and mid-size businesses in Egypt and MENA."
- gateling.com hero, AR: "شريكك التقني. بنبني السيستم اللي شركتك محتاجاه، وبنتولى الجانب التقني بدالك."
- Mostaql title: `مبرمج وشريك تقني: سيستم إدارة مخصص لشركتك` · Mostaql intro first line: "عملت سيستم لأتيليه بفرعين بيدير أكتر من ١٤٠٠ حجز في السنة ووفّر ٧٠٪ من وقت الإدارة" (both figures confirmed by the owner, 2026-11-28).
- Khamsat gig titles: `سأبرمج لك سيستم إدارة مخصص لشركتك` · `سأؤتمت عمليات شركتك: ربط واتساب والفواتير والتقارير`.
- Upwork title: `Technical Partner for SMBs | Custom Business Systems, Automation & Web Apps`.
- Group replies (channel 3): lead with a one-line question about their workflow, then a link to the AR page once it exists.

**Proposed next SEO phase: "Phase 5H" (replaces the parked atelier Phase 5)**
1. Write and ship the Arabic page above plus its EN twin and `hreflang`, amending the `seo-program.md` rule.
2. Add a FAQ to `/services` that answers cost questions without a price (quote after the request).
3. Rewrite the home hero (the "Next up" item in `focus.md` is now supported by this evidence).
4. Measure: Search Console baseline for the new URL at launch, re-check at 4 and 12 weeks. Expect few impressions: the aim is a handful of qualified enquiries, not traffic.
Effort: M. Branch `feat/seo-phase-5h-arabic-hire-intent`, off `main`.

## Seasonality and timing

Trends gave no clear hire-intent seasonality: `شركة برمجة` peaks 27 (w/c 27 Sep 2026) on a near-zero base. Freelance terms peak around late Nov to early Dec and early March (`مستقل` 100 on 30 Nov 2025 and 97 on 8 Mar 2026), so ship the marketplace profiles before December rather than waiting for the page.

## Measurement plan

No Search Console data exists for the new URL. Baseline at launch, then 4 and 12 weeks. Track also: marketplace invitations and replies (the weekly signal in `focus.md`).

## What was not checked

- **Keyword Planner:** not run (kept the run cheap; `lessons.md` notes it needs a customer Google Ads account, not a manager account). So **no volumes**: every demand statement is relative (Trends index) or presence/absence (autocomplete).
- **Search Console:** no queries for gateling.com for this niche.
- **Social search** (Facebook, TikTok, YouTube, Instagram): not run. Social scores are inferred from Facebook posts visible on the SERPs only.
- **Trends caveat:** values are relative inside each 5-term chart; many Arabic terms returned "not enough data" (`شركة سوفتوير`, `برمجة مواقع` and `تطوير تطبيقات` related queries, `hire developer`). `تصميم برنامج` (avg 61-69) is design-software demand (CapCut, AI image tools), not hire intent.
- **SERP capture:** 8-9 organic results per query, page-text order, not DOM-verified; SERP 6 is partial (6 entries). Gulf phrasing, Alexandria and city modifiers were not tested.
- **Competitor pages:** 6 competitor pages plus our 2; word counts not measured; the Method article captured was the closest match to the one that ranks.
