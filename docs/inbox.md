# WhatsApp inbox and site chat

Admin screen: `/chats`. Code: `src/features/system/inbox/`, widget in `src/features/core/chat-widget/`. Decision: [ADR-0012](decisions/adr-0012-whatsapp-inbox-owns-webhook.md).

## Flow
1. Meta posts to `/api/webhooks/meta` → stored in `webhook_events` → `meta/webhook.stored` job.
2. The job creates or updates the conversation (keyed by the customer's `wa_id`), links a lead by the last 10 digits of the phone, stores the message, and applies delivery receipts.
3. Routing (ADR-0013, `agent/lib/whatsapp-routing.ts`), per new message in an `ai`-owned chat:
   - from `OWNER_WHATSAPP_NUMBER` (exact match): forwarded to `HERMES_WEBHOOK_URL`, re-signed with `META_APP_SECRET`; the forwarded body holds only the owner's messages;
   - from anyone else: a per-sender burst limit (hashed `wa_id`), then the same junk filter, mute and daily budget as the site chat, then the debounced `agent/message.received` job; its reply is stored as an `ai` message (`pending`) and sent by `inbox/outbound.requested`;
   - setting 00026 ("AI Agent Answers WhatsApp") off: every message goes to Hermes as before.
   A `human`-owned chat gets neither. Delivery failures are stored on the message as `<Meta code>: <message>` (e.g. `131047` outside the 24-hour window) and logged with the code.
4. Admin replies are saved `pending`, set the chat to `human`, and the `inbox/outbound.requested` job sends them through the Cloud API. "Hand back to AI" returns the chat to the agent (or to Hermes for the owner's own number).
5. Site widget: open to everyone (ADR-0013). Signed-in users keep their `userId` thread; anonymous visitors get a thread keyed by `visitorId` from a signed httpOnly cookie, and pass Turnstile before their first message. `inbox.web.send` stores the message, runs the junk filter (`welcome` / `drop` / `strike` / `pass`, reason kept in `inbox_messages.screen`) and, for a message that passes, sends `agent/message.received`. That job (debounced 10 s per conversation, skipped while a human owns the chat) reserves budget, runs the in-app agent and stores the reply; the widget polls the thread and shows "typing" until it arrives.

## Environment (set in Vercel)
| Variable | Purpose |
|---|---|
| `META_APP_SECRET`, `META_WEBHOOK_VERIFY_TOKEN` | Already used by the webhook |
| `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID` | Cloud API sending |
| `HERMES_WEBHOOK_URL` | Hermes webhook (the ngrok URL); unset = no forwarding |
| `OWNER_WHATSAPP_NUMBER` | The owner's own WhatsApp number, international digits (e.g. `2011…`). Routes their messages to Hermes and receives booking alerts. Unset = nobody is routed to Hermes while the agent answers WhatsApp |
| `HERMES_WEB_CHAT_TOKEN` | Bearer token for `/api/inbox/ai-outbound` (the site chat no longer calls Hermes; `HERMES_WEB_CHAT_URL` is gone) |
| `JWT_SECRET_KEY` | Also signs the anonymous visitor cookie |

## Hermes changes needed (outside this repo)
- Point the Meta webhook at gateling.com instead of ngrok, and keep Hermes accepting the forwarded body.
- After Hermes sends a WhatsApp reply, POST `{waId, body, waMessageId}` to `/api/inbox/ai-outbound` with the bearer token, so the inbox shows its side.

Until those exist the inbox still works: customer messages and team replies show up; Hermes replies are missing from the thread and the site chat is answered by the in-app agent.
