# Business focus: the track

**Every session reads this before planning or starting work.** It holds what Mohamed is working
toward, what was decided and why, and which work is on hold. Update it in the same change that makes it stale.

Last reset: **2026-11-28**.

## The track check (do this first, every session)

1. Find which line below the request belongs to.
2. If it belongs to **Line A**, or it is a bug or upkeep on something already live, go ahead.
3. If it belongs to a **parked** line or to nothing on this page, stop before doing any work. Say
   in one or two lines: "This is off the track (Line X is parked because …). Do you want to switch,
   or put it on the parked list?" Start only after Mohamed confirms. If he switches, record the
   switch and the reason under "Decision log" in the same session.
4. Never quietly reopen something this page marks as killed or parked.

## Constraint that shapes everything: time comes in bursts

Mohamed's side-business time is not fixed. Family takes most weeks, and some weekends are free for
whole days. A plan that needs daily calls or a fixed daily hour fails here. So:

- **Async channels only.** Nothing that needs him live at a set time (no cold calling).
- **Two modes, no guilt:**

  | Mode | When | What happens |
  |---|---|---|
  | **Family week** | Most weeks | 0–20 min when possible: reply to inbound messages and platform invites. Skipping a week is allowed and isn't a failure. |
  | **Build weekend** | A free weekend | One finished deliverable from Line A's "next up" list, shipped and logged before the weekend ends. |

- Each session should end with one clear next deliverable, so a free weekend starts without planning.

## Line A (ACTIVE): get inbound clients for technical-partner work

**Goal:** people who are *already looking* for someone to handle their tech find Mohamed and
start the conversation themselves. Win condition: **the first paid project from an inbound lead.**

**Offer:** a technical partner for small and mid-size businesses: build or fix the system, website or
automation they need, and own the tech side so the owner doesn't have to.
Proof: the Atelier Alaa El-Kasry system (a live client), gateling.com itself, and the case studies on the site.

**Channels, in order:**

1. **Freelance marketplaces where buyers post the need:** Mostaql and Khamsat (Arabic market)
   and Upwork (international). Async: a profile plus a few proposals per build weekend.
   *Not yet evaluated or set up.*
2. **gateling.com SEO, aimed at "I need someone to build or handle this" searches.** The SEO program
   (`seo-program.md`) is the vehicle. The targeting changes: research hire-intent queries
   instead of atelier-software queries.
3. **Answering explicit "need a developer / need a system" posts** in Egyptian business groups
   (Facebook, LinkedIn). Replying to a stated need doesn't count as cold outreach.

**Next up (pick one per build weekend):**

- [x] Run `/seo-research` for the hire-intent niche (done 2026-11-28, reduced fidelity: no volumes).
      Report: [`seo-research/hire-intent-technical-partner.md`](seo-research/hire-intent-technical-partner.md).
      Result: one indexable Arabic page is recommended (owner to confirm); Nafezly joins the marketplace list.
- [x] Decide on the report's recommendation, then build "Phase 5H" (Arabic hire-intent page + cost FAQ with **no
      prices**; quote only after hearing the request). Done 2026-11-28 in the Phase 5H PR: `/ar/custom-systems`
      + English twin + hreflang + home hero rewrite. Still open: Mohamed reads the Arabic on a phone; Search Console baseline at launch.
- [ ] Set up a Mostaql profile with portfolio items from the existing case studies; then do the same for Khamsat/Upwork.
      - [x] Mostaql profile drafted (2026-11-28): [`marketplaces/mostaql-profile.md`](marketplaces/mostaql-profile.md). Mohamed still creates the account and pastes it in (checklist at the end of that file).
      - [x] Nafezly, Upwork and Khamsat drafted (2026-11-28): [`marketplaces/other-profiles.md`](marketplaces/other-profiles.md). Open decisions for Mohamed: Upwork's required hourly rate, and whether to publish Khamsat's one entry service (Khamsat requires a price on every service).
      - Proof wording: "1,400+ reservations / EGP 1.4M in a year" on profiles and the Arabic page; "about 1,600 / EGP 1.5M since launch" on the case study. Both are true; never say "1,600 in the first year".
- [ ] Rewrite the gateling.com home and services copy around the technical-partner offer, if the
      research shows the current wording doesn't match how buyers search.
      - [x] Home hero rewritten (2026-11-28, Phase 5H PR). Services page now has a cost FAQ (no prices) with `FAQPage` schema; the rest of the services copy is still to do.
- [x] Write one case study about the atelier system as a "what I built for a client" story (proof, not a product pitch).
      Done: `/work/atelier-alaa-el-kasry`, updated 2026-11-28 with the year-one numbers.

**Weekly signal to watch:** inbound conversations started (platform invites, site enquiries,
replies to posts). Nothing else counts as progress for this line.

## Line B (REOPENED 2026-12-03 as a self-serve SaaS, plan stage): atelier SaaS

- **Reopened by Mohamed on 2026-12-03** and kept open on 2026-12-16: a self-serve atelier SaaS (see the decision log). The history below explains the earlier kill.

- **Discovery sprint verdict: kill** (14–28 Nov 2026). Not one owner Mohamed talked to was interested
  in buying. The booking/double-booking pain was mostly denied. Details are in `discovery-sprint.md`.
- **Alternative pitch rejected (2026-11-28):** "manager visibility" (top dress, revenue per dress).
  The free "send me your booking logs and I'll make you a profit report" test was dropped because
  owners won't hand business logs to a stranger.
- **What continues:** the existing Atelier Alaa El-Kasry client is served as normal (bugs, upkeep).
  It serves as proof for Line A.
- **Parked with it:** SEO Phase 5 (atelier deep pass), atelier sales outreach through Jarvis, the
  distributor build, the CRM rebuild, registering the legal entity (waits for first income).
- **Reopen only if** an atelier owner comes in through Line A asking for exactly this.

## Line C (PERSONAL, parked from the business): home fitness coach app

Mohamed wants this for himself first. Idea notes: [`ideas/home-fitness-coach.md`](ideas/home-fitness-coach.md).
It isn't business work and doesn't compete with Line A for build weekends unless Mohamed says so
for a specific weekend. Note that choice in the decision log.

## Decision log

| Date | Decision | Why |
|---|---|---|
| 2026-11-14 | Discovery sprint on dress-rental ateliers, phone-first | Validate before building or selling more |
| 2026-11-28 | Atelier sales killed; Line A (inbound technical partner) becomes the only active line | No owner was interested; calling doesn't fit Mohamed's family time |
| 2026-11-28 | "Visibility report from your logs" test rejected | Owners won't share logs with a stranger |
| 2026-11-28 | Fitness coach app logged as a personal idea, parked from business time | It splits a scarce, irregular time budget |
| 2026-11-28 | **Approved by Mohamed 2026-11-28:** ship one indexable Arabic hire-intent page (not the full `/ar` tree); Nafezly added to Line A marketplaces | Every hire-intent SERP for Egyptian buyers is Arabic or marketplace-driven; solo developers rank with Arabic service pages. See `seo-research/hire-intent-technical-partner.md` |
| 2026-11-28 | No published prices on the site or marketplace profiles; quote only after hearing the request | Mohamed's call: price depends on the customer's actual need |
| 2026-11-28 | Proof = the atelier case study claims (70% admin time, 0 double-bookings, 2 branches) plus year-one usage from the live system (1,478 reservations, EGP 1.44M payments recorded) | Confirmed by Mohamed; numbers read from Alaa El-Kasry's dashboard, details in the research report |
| 2026-12-01 | Built the admin Chats inbox and the sign-in-first site chat widget (replaces the WhatsApp link). On track for Line A: every enquiry now lands in one inbox, which is the weekly signal. Requested by Mohamed because the WhatsApp number moved to the Cloud API | Inbound conversations started is Line A's only progress signal; the number can no longer be opened in a WhatsApp app |
| 2026-12-03 | Owner asked for a PC/services status panel on `/dashboard` (push endpoint + ops MCP + tables), judged as upkeep of tooling that serves Line A (Hermes answers inbound WhatsApp leads). Asked for twice, explicitly | Hermes is the inbound-lead responder; knowing it is down protects inbound conversations. See ADR-0011 |
| 2026-12-03 | **Line B reopened by Mohamed** as a self-serve atelier SaaS (multi-tenant, free-tier signup, Paymob billing). Plan only so far; the client's live site stays untouched. Plan: atelier repo `docs/saas/PLAN.md` | Mohamed asked for it explicitly and confirmed the switch on 2026-12-03, overriding the 2026-11-28 kill and the 'three paying shops first' gate. Open risk: the discovery sprint found no buyers, so the funnel is instrumented from day one |
