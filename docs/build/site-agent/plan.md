# Build plan: Gateling site & WhatsApp agent (in-code)

Status: **approved by the owner with the default answers** (2026-12-10): model `openrouter/free`; 40 model calls per sender per day (raised from 20 on 2026-12-11 for discovery interviews), 900 per day overall, mute for 24 h after 3 junk messages; anonymous site chat with Turnstile on the first message.
Branch: `feat/site-agent` (worktree `G:\apps\gateling.com-bot-booking`)

## Requirement (owner, 2026-12-10)

- An AI agent lives inside the gateling.com code and answers customers on two channels: the site chat (any visitor, signed in or not) and the WhatsApp Cloud API number +20 12 71741743.
- It runs on OpenRouter free models (1,000 requests/day tier).
- Junk never reaches the model: repeated greetings, spam, nonsense and harassment are handled in plain code, at zero requests.
- When the owner messages the API number from their own phone (201123862218), their personal Hermes on the PC answers, not the customer agent.
- It books the free 30-minute consultation using the booking services already shipped (commit 3882715).

## Premises (verified)

- Booking services exist: `listAvailableSlots`, `bookConsultation`, `requestCustomTime` in `src/features/system/bookings/server/bot-service.ts`.
- The inbox (ADR-0012) already stores WhatsApp and web threads (`inbox_conversations`, `inbox_messages`), has an `owner` switch (`ai` / `human`), a Meta webhook at `/api/webhooks/meta`, and a Cloud API sender.
- Today the site chat is sign-in-only and hands messages to Hermes via `HERMES_WEB_CHAT_URL`, which is not set, so nobody answers. WhatsApp deliveries are forwarded to `HERMES_WEBHOOK_URL`, also not set.
- Vercel production has `META_APP_SECRET`, `META_WEBHOOK_VERIFY_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN`.
- Preview deploys run `db:migrate` against the production database, so migrations must be additive.

## User stories (outcomes)

1. **Visitor gets an answer.** A visitor opens the site chat without signing in, asks about services, and gets a useful reply in their language within ~15 s.
2. **Customer books on WhatsApp.** A customer asks to talk, is offered up to 3 times for a day, picks one, and gets a confirmed 30-minute consultation; the owner sees the lead and booking in the admin.
3. **Serious client, custom time.** A client asks for a time not offered; the agent records it with `requestCustomTime` and the owner is emailed.
4. **Junk costs nothing.** "hi" gets one fixed welcome; a second "hi", gibberish, spam bursts and abuse get no model call. After 3 junk messages the sender is muted for 24 h. Every drop is visible in `/chats`.
5. **Budget holds.** Per-sender cap (default 40 model calls/day) and a global daily budget (default 900). Past the budget, the chat shows a fixed "leave your details, we'll get back to you" reply.
6. **Owner reaches Hermes.** A message from the owner's number goes, signed, to the personal Hermes through the ngrok address; the customer agent never sees it.
7. **Human takeover.** Switching a thread to `human` in `/chats` stops the agent for that thread.

## Architecture

New module `src/features/system/agent/`:

| Part | What it does |
|---|---|
| `filter.ts` (pure) | `screenMessage(text, recent)` → `welcome` / `drop` / `strike` / `pass`. Greeting and filler list (EN + AR + emoji), repeat detection, gibberish heuristics (symbol ratio, no vowels/Arabic letters, keyboard runs), EN + AR abuse word list. |
| `limits.ts` | Upstash Redis counters: per-sender daily calls, global daily calls, strikes and 24 h mute. Settings rows for the numbers. |
| `openrouter.ts` | Plain `fetch` to OpenRouter's OpenAI-compatible API. Model and fallback list from env. Timeout, one retry on 429/5xx. |
| `prompt.ts` | System prompt, taken from the Docker bot's `SOUL.md` (written from the live site), plus booking rules. |
| `turn.ts` | `runAgentTurn(conversationId)`: last N messages → model → a **JSON reply contract** `{ reply, action }` where `action` is `none` / `list_slots` / `book` / `custom_time` / `no_reply`. Validated with zod; actions call the booking services; phone comes from the thread, never from model text. |

Why a JSON contract and not native tool calls: free models differ in tool-call support; a validated JSON reply works on any of them and costs one call per turn (a slot lookup may need a second call to phrase the answer).

Flow:
1. Message stored in the inbox (web send or Meta webhook).
2. `screenMessage` runs synchronously. Non-`pass` results are stored with a reason and end there.
3. `pass` sends an Inngest event `agent/message.received` with **debounce ~10 s per conversation**, so a burst becomes one model call.
4. The Inngest job checks `owner === "ai"`, limits, runs the turn, stores the reply and sends it (web: thread poll picks it up; WhatsApp: existing Cloud API sender).

Routing on `/api/webhooks/meta`: sender matches `OWNER_WHATSAPP_NUMBER` → forward the original, re-signed delivery to `HERMES_WEBHOOK_URL`; everyone else → steps above.

Site chat: anonymous visitors get a signed cookie id; first message needs Turnstile (keys already in Vercel). Signed-in users keep their current thread.

New env: `OPENROUTER_API_KEY`, `OPENROUTER_MODEL` (+ optional fallbacks), `OWNER_WHATSAPP_NUMBER`, `HERMES_WEBHOOK_URL` (the ngrok address). `HERMES_WEB_CHAT_URL` / `_TOKEN` are retired.

Decision record: **ADR-0013**, "Customer agent lives in gateling.com", superseding ADR-0012's Hermes-answers-customers part (the inbox and webhook ownership stay).

## Breakdown (increments)

1. ADR-0013 + `filter.ts` with unit tests (EN/AR greetings, repeats, gibberish, abuse).
2. `limits.ts`, `openrouter.ts`, `prompt.ts`, `turn.ts` with mocked-fetch tests; settings rows; additive migration only if a column is needed (drop reason on messages).
3. Web chat: anonymous threads, Turnstile, Inngest debounced job, widget changes (no sign-in wall, "typing" state).
4. WhatsApp: owner routing to Hermes, customer path to the agent, replies via Cloud API.
5. `/chats` admin: dropped/muted markers, unmute action, budget counter.

Each increment: builder → tester (local DB only) → owner preview → production on the owner's go-ahead.

## Owner steps (not code)

- Create a separate OpenRouter key for gateling.com and paste it into Vercel as `OPENROUTER_API_KEY` (Sensitive, Production).
- Before increment 4 ships: set `OWNER_WHATSAPP_NUMBER` in Vercel (international digits). Without it the owner's own messages reach the customer agent, not Hermes, and no WhatsApp booking alert is sent.
- After increment 4 ships: set the Meta app's webhook to `https://gateling.com/api/webhooks/meta` with the verify token already in Vercel.
- Change the site's WhatsApp link from the personal number to +20 12 71741743 (can ride in increment 3).

## Open questions

1. Model: `openrouter/free` (router across free models) or a fixed model such as the one Hermes uses (`nvidia/nemotron-3.5-lightning:free`)?
2. Default caps OK: 20 model calls per sender per day, 900 per day overall, mute after 3 junk messages for 24 h?
3. Anonymous site chat with Turnstile on the first message: OK?

## Progress log

- 2026-12-10: plan drafted and approved. ngrok Windows service running; `https://unfiercely-elvina-tubularly.ngrok-free.dev` → localhost:8090 (502 until Hermes's WhatsApp Cloud adapter listens). `OPENROUTER_API_KEY` set in Vercel production by the owner.
- 2026-12-10 (increments 1 and 2, builder): ADR-0013 written and linked from ADR-0012 and `docs/STATE.md`. Built `src/features/system/agent/`: `lib/filter.ts` + `lib/abuse-words.ts` (235 tests), `lib/limits.ts`, `lib/replies.ts` (fixed texts), `server/openrouter.ts`, `server/prompt.ts`, `server/turn.ts` (mocked-fetch and mocked-booking tests). New settings 00023 (per-sender daily calls, 20), 00024 (global daily calls, 900), 00025 (strikes before mute, 3) with en/ar labels; env `OPENROUTER_API_KEY`, `OPENROUTER_MODEL` (optional). No migration. `tsc`, `vitest run` and `npm run build` green; Biome would not start on this machine (missing Windows DLL), so lint was not run. Decisions: slot offers, booking confirmations and custom-time acknowledgements are fixed text built from the booking service's real answer (the model's `reply` is dropped for those actions, no second model call); a limits caller reserves one call per turn with `reserveModelCall` and charges the extra repair call from `result.calls` with `chargeExtraModelCalls`; `book` sends business name "Not provided" and the customer's last three messages as the need, because the action contract carries neither.
- 2026-12-10 (increment 3, builder): anonymous web threads and the debounced agent job. Migration `0033_inbox_visitor_screen` (additive: `inbox_conversations.visitorId` varchar(64) + unique index, `inbox_messages.screen` varchar(32)). `inbox.web.thread`/`send` are public: signed-in users keep their `userId` thread, anonymous visitors use a signed httpOnly cookie (`gl_visitor`, HMAC with `JWT_SECRET_KEY`); first message of a new anonymous thread needs Turnstile (new bot-guard action `chat`, 10 new threads/h/IP), plus a Redis burst limit per visitor (8/min) and per IP (20/min), fail open. Send runs `screenMessage` (`server/intake.ts`): welcome and junk are stored with the reason in `screen`, a pass from a muted sender is marked `muted`, otherwise `agent/message.received` is sent. Inngest `on-agent-message-received` (debounce 10 s per conversation, two steps: decide/reserve, then answer/charge/store) stores the reply through the inbox service; WhatsApp replies are stored `pending` and delivered by the existing `inbox/outbound.requested` sender, so increment 4 only has to route. Over-budget senders get the fixed `OVER_BUDGET` text once per Cairo day (Redis). `inbox/web-message` and the Hermes web-chat hand-off are removed along with `HERMES_WEB_CHAT_URL`; `HERMES_WEB_CHAT_TOKEN` stays because `/api/inbox/ai-outbound` (Hermes reporting its WhatsApp replies) still uses it. Widget has no sign-in wall, shows Turnstile only before the first anonymous message and a typing state (max 30 s). `BUSINESS_WHATSAPP_NUMBER` is now +201271741743; a `WHATSAPP_NUMBER` setting in the DB still overrides it. Biome could not run on this machine; `tsc`, `vitest run` and `npm run build` are green.
- 2026-12-11 (office-hours intake, builder): the agent's "Discovery" prompt section is replaced by "Project discovery", a condensed customer version of the office-hours skill from Garry Tan's gstack (MIT, (c) 2026 Garry Tan; credit in `server/prompt.ts`). One question at a time, gentle push for specifics, a "Did I get that right?" confirmation, no budget question. New action `brief` (+ `qualification`: verdict strong / needs_work / not_a_fit, reasons, missing info, confidence), validated strictly by `lib/brief.ts` (strings trimmed and capped, lists capped; the customer's contact comes from the thread only). The customer only sees the model's closing `reply` (replaced by a fixed text if empty or if it leaks a verdict word); an invalid brief or a failed delivery logs a code and never fails the turn. Delivery (`server/brief-deps.ts`): the lead is the conversation's linked lead, else the one for the phone (WhatsApp number or one typed in the web chat; same last-ten-digits rule as the booking bot), else a new phone-less prospect (`source: site_agent`, signed-in user's email); the formatted brief and verdict are appended as a `note` activity, `inbox_conversations.leadId` is set, and Inngest `agent/brief.submitted` (`on-agent-brief-submitted`) emails the owner (subject has the verdict and business). One brief per conversation per Cairo day (Redis `SET NX`, fails open, released if storing fails). Setting 00023 default raised from 20 to 40 (new databases only; an existing 00023 row keeps its value). No migration. The verdict is never sent to the customer.

- 2026-12-11 (model switch, builder): the agent's default model is now `nvidia/nemotron-3.5-super-vl:free` with `nvidia/nemotron-3-ultra-550b-a55b:free` as a one-attempt fallback (429, 5xx, timeout, network error, empty content), because Lightning ignored a customer's correction and repeated its summary. Reasoning stays off; history limit 12 to 30; a repeat guard makes one extra call (purpose `repeat`) when a reply equals the previous agent message.
- 2026-12-11 (increment 4 + AI bookings, builder): `on-meta-webhook-stored` routes per message (`agent/lib/whatsapp-routing.ts`): owner (`OWNER_WHATSAPP_NUMBER`, exact match) → Hermes with a body filtered to the owner's messages; customers → burst limit per hashed `wa_id` (8/min) → `routeCustomerMessage` → debounced agent job → reply stored `pending` and sent by `inbox/outbound.requested`; `human` chats → nobody. New setting 00026 "AI Agent Answers WhatsApp" (on by default; off = forward to Hermes as before). Send failures are stored as `<Meta code>: <message>` and logged with the code; step results no longer carry message text. AI bookings appear on `/bookings` through a `UNION ALL` of `bookings` and the agent's `demo_scheduled` activities (source column "AI chat"/"WhatsApp", "Open lead" action); the booking service records the source in the activity outcome. New Inngest `lead/consultation-booked` and the reworked `lead/custom-time-requested` email the owner and try a WhatsApp text (131047 logged, not thrown). No migration, no backfill (the production booking shows as "AI chat"). New env `OWNER_WHATSAPP_NUMBER`. The union SQL was run against the local database in a rolled-back transaction.
- 2026-12-15 (builder, branch `feat/hermes-model-chain`): primary model is now `meta/muse-ember-1.1:free` (Hermes's), fallback unchanged. Busy notice (`server/busy-notice.ts`, `BUSY` in `lib/replies.ts`) after 6 s of a running turn, once per chat per 10 minutes; per-request timeout 12 s; optional env `OPENROUTER_PAID_FALLBACK_MODEL` (unset = free only). See ADR-0013 addenda of 2026-12-15. Unit tests added but not run locally (`npm ci` refused: lock file out of sync); the Vercel preview build typechecks.
- 2026-12-15 (live tests): Muse Ember dropped for the site (400 with reasoning off; past the 12 s limit with reasoning on). Chain is now Nemotron Ultra, then super-vl (one attempt); a 400/404/422 moves to the next model; failures log the model, status and OpenRouter's error text; a limit that runs out while the body is still coming counts as a timeout. Debounce cut from 10 s to 4 s.
- 2026-12-15: the agent reads near-miss answers (plain text, response/message/answer keys, string or unknown actions) without a second model call, and logs why a repair was needed.
