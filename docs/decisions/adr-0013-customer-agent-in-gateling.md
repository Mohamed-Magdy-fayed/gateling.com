# ADR-0013: The customer agent lives in gateling.com

- **Date:** 2026-12-10
- **Status:** accepted
- **Supersedes:** the "Hermes answers customers" part of [ADR-0012](adr-0012-whatsapp-inbox-owns-webhook.md)

## Context
ADR-0012 made gateling.com own the WhatsApp webhook and the AI/human switch, and let Hermes (the personal agent on the owner's PC) answer customers. In practice nobody answers: `HERMES_WEB_CHAT_URL` and `HERMES_WEBHOOK_URL` are unset, the site chat needs a sign-in, and a PC that is off means a silent business number. The booking services (`listAvailableSlots`, `bookConsultation`, `requestCustomTime`) now exist in-process, so an agent in the same codebase can book the free 30-minute consultation without a network hop.

## Decision
The customer agent, for both site-chat visitors and WhatsApp customers, runs inside gateling.com (`src/features/system/agent/`) on OpenRouter free models (`OPENROUTER_MODEL`, default `openrouter/free`; `OPENROUTER_API_KEY`).

- Junk never reaches the model: a pure filter (`screenMessage`) drops repeats and repeated greetings, answers a first greeting with a fixed welcome, and strikes gibberish and abuse. Three strikes mute the sender for 24 hours.
- Spend is capped in Redis: a per-sender daily budget (default 40 model calls) and a global daily budget (default 900), both editable in system settings. Past the budget the sender gets a fixed "leave your details" reply.
- The model answers through a validated JSON contract (`reply` plus one `action`), not native tool calls, because free models differ in tool-call support. Booking actions call the in-process booking services; the phone and name come from the conversation record, never from model text.
- Site chat is open to anonymous visitors: a signed httpOnly cookie (`JWT_SECRET_KEY`, HMAC) keys their thread by `visitorId`; the first message of a new anonymous thread needs a Turnstile token, and sends are burst-limited per visitor and per IP in Redis.
- What stays from ADR-0012: the inbox tables, gateling.com owning `/api/webhooks/meta`, and the `owner` (`ai` / `human`) switch. `ai` now means the in-app agent; `human` stops it for that thread.
- The owner's own WhatsApp number is routed differently: messages from `OWNER_WHATSAPP_NUMBER` are forwarded, re-signed, to the personal Hermes at `HERMES_WEBHOOK_URL` (an ngrok address) and never reach the customer agent. `HERMES_WEB_CHAT_URL` is retired (removed in increment 3). `HERMES_WEB_CHAT_TOKEN` stays for now: it guards `/api/inbox/ai-outbound`, where Hermes reports its WhatsApp replies.

## Alternatives considered
- **Keep Hermes as the customer agent:** depends on a PC and a tunnel being up, and cannot share the booking services' database transactions.
- **A paid model API:** better answers, but a cost for every abusive message; the free tier plus a code filter keeps the cost at zero.
- **Native tool calls:** cleaner in theory, unreliable across free models.

## Consequences
- Answer quality is bounded by whatever free model OpenRouter routes to; a fixed fallback reply covers model failures and invalid output.
- The daily budget is a hard ceiling (OpenRouter's free tier is about 1,000 requests a day), so a flood degrades to the fixed reply rather than to a bill.
- Replies are produced by a background job (Inngest, debounced per conversation), so a web visitor sees a short "typing" state rather than an instant answer.
- Hermes keeps one job on this number: the owner's own messages.

## Addendum 2026-12-11: office-hours intake
When a visitor brings a project idea, the agent runs a condensed, customer-friendly version of the "office-hours" skill from Garry Tan's gstack (MIT, (c) 2026 Garry Tan; paraphrased, credited in `prompt.ts`): one question at a time, gentle challenges to vague answers, a read-back ("Did I get that right?"), then a `brief` action. The brief (problem in the customer's words, current process, users, first version, success measure, constraints, open questions) is stored as a note on the lead timeline and emailed to the owner with an internal verdict (strong, needs_work, not_a_fit). The customer never sees the verdict and every customer gets the same polite close; prices and timelines stay off limits and budget is not asked. The default per-sender daily model-call limit rose from 20 to 40 because an interview needs more turns.

## Addendum 2026-12-11: model switch
The default model moved from `nvidia/nemotron-3.5-lightning:free` to `nvidia/nemotron-3.5-super-vl:free`, with `nvidia/nemotron-3-ultra-550b-a55b:free` tried once when the primary fails (429, 5xx, timeout, network error, empty content), because Lightning ignored a customer's correction and repeated its previous summary. Reasoning stays off, the history window is 30 messages, and a repeat guard makes one extra model call when a reply equals the agent's previous message. `OPENROUTER_MODEL` still overrides the primary if it is free.

## Addendum 2026-12-11: WhatsApp routing and AI bookings
- **Routing (increment 4).** A new WhatsApp message from exactly `OWNER_WHATSAPP_NUMBER` (full-number match, not the last-ten-digits lead rule, because it decides who reaches the personal agent) is forwarded to Hermes; the re-signed body holds only the owner's messages. Every other sender goes through a per-sender burst limit (hashed `wa_id`), the site chat's junk filter, mute and budget, and the debounced agent job; replies go out through the existing Cloud API sender. No Turnstile on WhatsApp. A `human`-owned chat gets neither. Setting 00026 ("AI Agent Answers WhatsApp", default on) switches the customer path off and falls back to forwarding every AI-owned delivery to Hermes.
- **AI bookings on the Call Bookings page.** The agent's bookings are not copied into `bookings`. That table is shaped for account holders (required `userId` and `email`, its own Meetings room per booking, customer emails on confirm and cancel), while an agent booking is a lead's `demo_scheduled` activity that already holds the slot and owns the lead's room. Relaxing `userId`/`email` would also not be additive while production code reads the shared database. The admin list therefore reads a `UNION ALL` of `bookings` and the agent's demo activities (`created_by = system:site-agent`), with the source (`AI chat` / `WhatsApp`, from the activity outcome) and a status derived from the lead (confirmed while it is the lead's current demo, completed after `demo_done`/`won`, else cancelled). Those rows are managed from the lead. Existing agent bookings show without a backfill; outcomes written before the source was recorded are site-chat bookings, since WhatsApp did not reach the agent then.
- **Owner alerts.** Every agent booking (`lead/consultation-booked`) and custom-time request emails the owner (who, Cairo time, phone, need, links) and then tries a WhatsApp text to `OWNER_WHATSAPP_NUMBER`. Outside Meta's 24-hour window the text fails with 131047; that is logged as a code and never fails the job.

## Addendum 2026-12-15: Hermes's primary model, OpenRouter only
The default model moved from `nvidia/nemotron-3.5-super-vl:free` to `meta/muse-ember-1.1:free`, the primary of Hermes (the owner's local agent); `nvidia/nemotron-3-ultra-550b-a55b:free` stays the one-attempt fallback. A retest of Hermes's whole chain on 2026-12-15 (Arabic and English customer questions) found only the OpenRouter models fast: Muse Ember about 3 s, Nemotron Ultra 4-5 s. The chain's free NVIDIA NIM models (Kimi K3.1 Pro overloaded, Step 5 8-20 s, MiniMax M3.1 Flash mixing Chinese and English into Arabic) and Gemini 3.8 Flash (26-57 s, cut-off answers) are left out; NVIDIA's free endpoints are for testing, not real users, and Gemini's free tier trains on chats. Hermes's last step, the paid `z-ai/glm-5.3-flash` (fastest and best in the retest), is not added: this agent runs free models only unless the owner decides otherwise. Muse Ember thinks before answering, so `max_tokens` must stay at 2000: a 400-token cap returned empty replies.

## Addendum 2026-12-15 (later): busy notice, faster hand-off, optional paid last step
- **Busy notice.** When a model turn is still running 6 s after it starts (`BUSY_NOTICE_AFTER_MS`), the customer gets one fixed message, in their language, saying we are a little busy and the reply may take a few moments; the real reply follows. It never comes from the model. A Redis claim (`agent:busy-notice:<conversation>`, 10 minutes) keeps it to one per chat in that window, so an Inngest retry of the answer step cannot send it twice; the claim fails closed. The agent's own turn drops stored busy notices from the thread it reads (`isBusyNotice`), so the model never sees them and a retried turn still finds the customer's message last. A slow turn that ends with no reply (`no_reply`) leaves only the notice; this is accepted as rare.
- **Faster hand-off.** The per-request timeout dropped from 20 s to 12 s: a healthy free model answers in 3-5 s, so a request still open at 12 s is better handed to the fallback.
- **Optional paid last step.** `OPENROUTER_PAID_FALLBACK_MODEL`, unset by default, names one model tried once only when every free model failed in a retryable way (429 including the free daily cap of 1,000 requests, 5xx, timeout, empty). Free models alone cannot promise to never run out: OpenRouter's `:free` cap is shared by every caller of the account, Hermes included. Setting it spends OpenRouter credit, so it is set only with the owner's yes.
