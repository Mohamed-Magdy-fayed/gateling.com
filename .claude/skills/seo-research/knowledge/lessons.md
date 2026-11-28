# Lessons from /seo-research runs

Append-only, newest first, one dated line per lesson. The orchestrator reads this before every
run and must follow it. Generalise ("Keyword Planner hides Franco terms") rather than recording
niche trivia, which belongs in that niche's report.

- 2026-11-28 — Sentence-style hire-intent phrasing (`عايز حد يعملي برنامج`, `مبرمج يعمل سيستم لشركتي`) returns empty autocomplete in Arabic and English; its demand shows only in the SERP (marketplace project posts, Facebook groups). Don't read empty autocomplete as no demand.
- 2026-11-28 — Brief the worker to read the suggest endpoint from inside its own tab (about 75 probes in one pass); far cheaper than navigating per probe.
- 2026-11-28 — The worker again navigated a pre-existing user tab despite the rule and left it at a malformed URL. Put "if you must reuse a tab, never navigate it; open a new one" in every page-job brief, and ask the user to check their tabs afterwards.
- 2026-11-28 — Trends terms like `سيستم` and `تصميم برنامج` are polluted by news and design software; check related queries before using them as hire-intent demand.
- 2026-11-26 — Keyword Planner fails when the signed-in Google Ads login has only Manager (MCC) accounts: the planner says "Please select an account". Check the account type before briefing the worker; a customer account (no spend) is needed.
- 2026-11-26 — For thin B2B niches, skip the alphabet sweep: ~300 autocomplete probes cost ~370K Haiku tokens and 423 tool calls and almost all came back empty. Bare seeds + modifiers + Trends answer "is there demand" for a fraction of the cost.
- 2026-11-26 — Egyptian B2B software terms (`برنامج اتيليه`) can show Trends avg 0 and an empty autocomplete while 5 vendors fight over the SERP. Low demand ≠ no competition; say both.
- 2026-11-26 — English "atelier system/app/software" is polluted by the Atelier video games and Italian "gestionale" software. Use "dress rental software" for English seeds.
- 2026-11-26 — Google's AI answers for Egyptian business how-to queries can cite Gulf sources and quote SAR prices; check the currency and country of AI/PAA answers, it is often the open gap.
- 2026-11-26 — Brief the worker never to navigate a pre-existing tab: the first run reused one of the user's tabs by mistake.
- 2026-11-26 — Knowledge base created. No runs yet. First intended run: the atelier niche
  (Phase 5 "Atelier deep pass" in `docs/seo-program.md`).
