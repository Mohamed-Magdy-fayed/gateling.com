# WhatsApp bot booking (booking_bot MCP)

## Requirement
The Gateling WhatsApp bot (Hermes, customer-facing, in Docker; ADR-0012 routes its chats through the inbox) must offer a client a few open consultation slots and book one, without access to any other lead or admin data.

## Premises (checked in code 2026-12-10)
- `bookings.getAvailability` computes open slots (settings + confirmed bookings + blackouts) in `src/features/system/bookings/lib/slots.ts`; `bookings.book` needs a website user (`bookings.userId` NOT NULL).
- Sales MCP `log_outcome` `bookDemo` creates a 45-min Meetings room per lead via `on-lead-demo-scheduled`, but never checks availability; demos are not counted as busy time.
- API keys: `gl_live_` bearer, scopes in `src/drizzle/schemas/system/api-keys-table.ts`; MCP servers built with `mcpRoute()`.
- The inbox (ADR-0012) links WhatsApp conversations to leads by the last 10 digits of the phone.

## Owner decisions (2026-12-10)
- Consultation length: **30 minutes**.
- Offer only a **few slots per day** (cap enforced server-side, default 3, configurable in settings); never expose the full free calendar.
- Bookings in offered slots are **auto-confirmed**.
- If no offered slot fits, the client asks for a custom time; the owner decides (nothing is booked).
- The bot must not get the `sales` scope.

## Stories
- **S1 (must):** With a `booking_bot` key, `list_available_slots` returns at most N open 30-min slots per day for the next days, in Africa/Cairo, never more. Check: call the tool; count per day ≤ N; slots exclude bookings, blackouts and scheduled demos.
- **S2 (must):** `book_consultation` with name, WhatsApp phone, business, need, startsAt books a 30-min consultation if (and only if) that slot is still open, finds the lead by phone (same last-10-digits rule as the inbox) or creates an inbound lead (source whatsapp_bot), records the demo so the existing job creates the Meetings room, and returns only that booking's time (and the guest link when available). Check: book a slot; it disappears from S1; booking the same slot again fails with a clear error; a phone with an upcoming consultation cannot book a second.
- **S3 (must):** `request_custom_time` stores the client's preferred times on the lead (note/activity) and notifies the owner; books nothing.
- **S4 (must):** A `booking_bot` key can call nothing else: not the sales, content, discovery or ops servers, and no tool returns other leads. A `booking_bot` key cannot carry other scopes. Check: call `/api/mcp/sales` with it → 403.
- **S5 (must):** Scheduled lead demos (any source) count as busy time for website bookings too, so nothing double-books. Check: schedule a demo; the website's availability no longer offers that slot.
- **S6 (should):** The admin can create a `booking_bot` key in the existing API key dialog, and set N in settings.

## Not in scope
Hermes-side changes (MCP config, ai-outbound reporting), template messages, rescheduling/cancel from WhatsApp.

## Progress log
- 2026-12-10: plan written from the owner's decisions; builder dispatched on branch `feat/whatsapp-bot-booking` (worktree `G:\apps\gateling.com-bot-booking`).
- 2026-12-10 (T1, scope change): owner moved the agent inside gateling.com, so there is no `booking_bot` key scope, no `/api/mcp/booking` route and no `docs/booking-mcp.md`. Built the in-process booking logic instead. Service functions, all in `src/features/system/bookings/`:
  - `server/bot-service.ts`
    - `listAvailableSlots(db, { days }, now?)` returns `{ timezone, slotMinutes: 30, days: [{ date, slots: ISO+02:00[] }] }`. At most N per day, earliest first (stable: booking one slot never removes another offered one), days with nothing open omitted. N is system setting `00022` `BOOKING_BOT_SLOTS_PER_DAY` (default 3). Throws `BookingBotError("booking_disabled")` when the website booking switch is off.
    - `bookConsultation(db, actorId, input, now?)` runs in one transaction under `pg_advisory_xact_lock` (all bot writes serialise). It re-checks that the slot is one `listAvailableSlots` would show, refuses a phone that already has an upcoming demo (`already_booked`), then finds the lead by the last 10 digits (the shared `leadPhoneTailMatches` rule, also used by the inbox) or creates a `prospect` lead with source `whatsapp_bot`. It logs a `demo_scheduled` activity (30 min, status `demo_scheduled`, auto-confirmed) and sends `lead/demo-scheduled` with `durationMinutes: 30`, so `on-lead-demo-scheduled` opens the Meetings room. Returns `{ startsAt (Cairo ISO), durationMinutes, meetingUrl|null }`. Errors are `BookingBotError` with codes `slot_unavailable`, `already_booked`, `booking_disabled`, `rate_limited`, `invalid_phone`.
    - `requestCustomTime(db, actorId, input)` finds or creates the lead, writes a `note` activity with the preferred times, and sends `lead/custom-time-requested`. `on-lead-custom-time-requested` emails the owner (contact-email setting). Books nothing.
  - `server/bot-schemas.ts`: zod inputs `listSlotsInput`, `bookConsultationInput`, `requestCustomTimeInput`. Callers must parse with them; the service takes already-parsed input.
  - `server/busy.ts`: `getBusyIntervals` is shared by the website `bookings.getAvailability` and the bot. It now also counts each lead's latest `demo_scheduled` activity (lead still `demo_scheduled`) for its real length: `lead_activities.durationMinutes`, null meaning 45.
  - Migration `0032_lead-activity-duration`: nullable `lead_activities.durationMinutes`. Additive, no data effect.
  - Per-phone limit: 6 write attempts an hour (Upstash, fails open).
- Known gap (superseded by the follow-up below): website `bookings.book` lock.
- 2026-12-10 (T1 follow-up): website `bookings.book` now runs in a transaction under the same `pg_advisory_xact_lock` as the agent's writes (`bookings/server/booking-lock.ts`, one key), so the two cannot race. `bookConsultation` no longer returns `meetingUrl` (result is `{ startsAt, durationMinutes }`); the owner/email flow carries room links. Known duplicate-by-phone case (kept on purpose): a phone that matches only a contact-form (`inbound`) lead gets its own new `prospect` lead with source `whatsapp_bot`, because only prospects can hold a demo.
