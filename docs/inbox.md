# WhatsApp inbox and site chat

Admin screen: `/chats`. Code: `src/features/system/inbox/`, widget in `src/features/core/chat-widget/`. Decision: [ADR-0011](decisions/adr-0011-whatsapp-inbox-owns-webhook.md).

## Flow
1. Meta posts to `/api/webhooks/meta` → stored in `webhook_events` → `meta/webhook.stored` job.
2. The job creates or updates the conversation (keyed by the customer's `wa_id`), links a lead by the last 10 digits of the phone, stores the message, and applies delivery receipts.
3. If a customer message landed in an `ai`-owned conversation, the raw delivery is forwarded to `HERMES_WEBHOOK_URL`, re-signed with `META_APP_SECRET`.
4. Admin replies are saved `pending`, set the chat to `human`, and the `inbox/outbound.requested` job sends them through the Cloud API. "Hand back to AI" returns the chat to Hermes.
5. Site widget: signed-in visitors only. Messages go to the web conversation; the `inbox/web-message` job asks Hermes (`HERMES_WEB_CHAT_URL`) unless a human owns the chat.

## Environment (set in Vercel)
| Variable | Purpose |
|---|---|
| `META_APP_SECRET`, `META_WEBHOOK_VERIFY_TOKEN` | Already used by the webhook |
| `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID` | Cloud API sending |
| `HERMES_WEBHOOK_URL` | Hermes webhook (the ngrok URL); unset = no forwarding |
| `HERMES_WEB_CHAT_URL` | Hermes endpoint for site chat: receives `{conversationId, user, history}`, must answer `{reply}` |
| `HERMES_WEB_CHAT_TOKEN` | Bearer token for both the site-chat call and `/api/inbox/ai-outbound` |

## Hermes changes needed (outside this repo)
- Point the Meta webhook at gateling.com instead of ngrok, and keep Hermes accepting the forwarded body.
- After Hermes sends a WhatsApp reply, POST `{waId, body, waMessageId}` to `/api/inbox/ai-outbound` with the bearer token, so the inbox shows its side.
- Add a handler for the site-chat call that returns `{reply}`.

Until those exist the inbox still works: customer messages and team replies show up; Hermes replies are missing from the thread and the site chat answers with a holding message.
