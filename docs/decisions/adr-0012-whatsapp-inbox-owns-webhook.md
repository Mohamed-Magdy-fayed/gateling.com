# ADR-0012: gateling.com owns the WhatsApp webhook and the AI/human switch

- **Date:** 2026-12-01
- **Status:** accepted; the "Hermes answers customers" part is superseded by [ADR-0013](adr-0013-customer-agent-in-gateling.md)

## Context
The Gateling number runs on the WhatsApp Cloud API, so it cannot be opened in the WhatsApp apps. Hermes (the AI agent on Mohamed's PC) used to receive the webhook directly. The team needs to read every conversation, reply, and stop the AI from talking over a human, and the site needs a chat that feeds the same inbox.

## Decision
We will point the Meta webhook at gateling.com only. `/api/webhooks/meta` stores each signed delivery, then the `meta/webhook.stored` job writes `inbox_conversations` and `inbox_messages` and forwards the delivery to Hermes (re-signed with the app secret) only when a customer message belongs to a conversation whose `owner` is `ai`. An admin reply sets `owner = human`, so Hermes stops receiving that chat until someone hands it back. Hermes reports its own replies to `/api/inbox/ai-outbound`, because Meta does not echo messages an API number sends. The site widget writes web conversations into the same tables (since ADR-0013 the in-app agent answers them, not Hermes).

## Alternatives considered
- **Hermes keeps the webhook and mirrors to gateling.com:** gateling.com cannot stop Hermes, so the handoff would depend on Hermes polling our state.
- **A flag Hermes reads per message:** adds a network round trip on Hermes's hot path and fails open if gateling.com is down.

## Consequences
gateling.com becomes a hard dependency of the AI path: if it is down, Meta retries and Hermes is silent. The Meta app's webhook URL must change from ngrok to gateling.com, and Hermes needs `HERMES_WEBHOOK_URL`. Free-form replies work only inside WhatsApp's 24 hour window; outside it the admin UI says so (template messages are a follow-up).
