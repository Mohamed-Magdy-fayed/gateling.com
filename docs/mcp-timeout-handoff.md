# Handoff: `/api/mcp/sales` & `/api/mcp/discovery` 300s timeouts

Source of truth: Vercel runtime logs for production deployment `dpl_GjNVJdEm3HfHZq8zfLqMQh2HHFBM`
(project `gateling-com`, team `team_ryMxulGwt0iEF16elv0QXSLO`, region `iad1`, runtime `nodejs24.x`,
domain `gateling.com`).

## Symptom
Every request to `POST /api/mcp/sales` and `POST /api/mcp/discovery` ends with:

    Vercel Runtime Timeout Error: Task timed out after 300 seconds

- Paired errors: sales + discovery land within ~1s of each other, repeatedly.
- Cadence ~every 2–4 minutes over the observed hour.
- Last hour (19:48–20:48 UTC): 12 sales + 12 discovery timeouts (~24 total).
- Strict last-10-minute window (20:38–20:48): 0 log lines — the site was quiet, but
  the hour shows the recurring failure.
- No 401/403 floods, no injection/scan signatures. The rhythm (paired, ~2–3 min apart)
  matches automated retries from the `claude.ai gateling-sales` / `claude.ai
  gateling-discovery` MCP connectors, not hostile traffic. `/api/mcp` (content) is not
  erroring in the same window.

## Code path
- `src/app/api/mcp/sales/route.ts` and `src/app/api/mcp/discovery/route.ts`
  are thin wrappers: `mcpRoute(scope, builder, logTag)` and export
  `{ serve as GET, serve as POST, serve as DELETE }`.
- `src/features/system/api-keys/server/mcp-route.ts`:
  - resolves API key (`resolveApiKeyRequest`), builds a per-request MCP server,
  - wraps it with `createMcpHandler` from `@modelcontextprotocol/server` (^2.0.0),
  - returns `handler.fetch(request, { authInfo: {...} })`.
- No `export const maxDuration` / `export const runtime` on these routes. Vercel Hobby
  max function duration is 300s, so the function is being held open for the full window
  and then reaped — this is a hang, not slow compute (the logical tool calls should be
  fast).

## Leading hypotheses (verify in node_modules + SDK docs before fixing)
1. **Streamable-HTTP SSE stream held open on serverless.** Exporting `GET = serve` lets a
   client open the SSE stream; a stateless serverless function then sits on that open
   response until maxDuration, then Vercel kills it at exactly 300s. If POST responses are
   also returned as SSE and not closed, same result.
2. **Stateless vs stateful mismatch.** `createMcpHandler` may default to a session model
   that keeps the response stream open awaiting server->client messages. For a deployed,
   horizontally-scaled, stateless endpoint this must be JSON response mode / no persistent
   stream.
3. **Hanging tool work** (less likely given paired cadence): an unbounded DB/trpc call with
   no timeout inside a tool handler. Check the `buildSalesMcpServer` /
   `buildDiscoveryMcpServer` tools for missing timeouts.

## Fix direction (pick after confirming #1/#2)
- For a stateless serverless MCP endpoint: serve **POST only**; return 405 for GET/DELETE
  (no always-open SSE stream), OR
- Configure the handler to answer POST with a plain JSON MCP response
  (`application/json`) instead of an open SSE stream, closing immediately after the result.
- Add `export const maxDuration` only if a genuinely long operation exists; it does not fix
  an open stream.
- Add bounded timeouts (`AbortSignal.timeout`) around any external/DB calls inside tools.
- Keep it compatible with the existing `claude.ai` connectors (Streamable HTTP), and keep
  the `sales`/`discovery` scope + `authInfo` contract in `mcp-route.ts` unchanged.

## Constraints
- Branch: work off `main` (current `ca77e68`). Do not deploy to production without review.
- Don't change the API-key scope/auth behavior or the per-request actor contract.
- Preserve input/output of existing tools; this is an infrastructure/timeout fix.

## Verification
- `npm run lint` / typecheck, and any existing tests around api-keys / mcp.
- Reproduce locally: run `next dev`, hit `POST /api/mcp/sales` with a valid key, confirm the
  response returns and the connection closes (no hanging stream).
- After deploy to a preview: confirm a sales/discovery tool call returns normally and no
  300s timeout rows appear in `vercel logs`/runtime logs for that deployment.
## Resolution (2026-11-30, branch `fix/mcp-timeout`)
**Root cause (confirmed in `@modelcontextprotocol/server` 2.0.0 source, `index.mjs` `createMcpHandler`
+ `mcp-*.mjs` `createListenRouter`):** a 2026-07-28 client (the claude.ai connectors) POSTs
`subscriptions/listen`. The SDK answers it with an SSE stream (ack + 15s keep-alives) that only ends
on client abort or `handler.close()`; `responseMode: 'json'` explicitly does not apply to it. We build
a fresh handler per request and never closed it, and its in-memory bus never receives events, so the
stream idled until Vercel's 300s cap; the connector then re-listened, producing the recurring paired
timeouts. Hypothesis 1 was half right: legacy GET/DELETE already got 405 from the SDK, the hang was
on POST. `responseMode: 'json'` was not enabled: it does not cover listen streams and logs a warning
on every handler construction.

**Fix:**
- `mcp-deadline.ts`: `fetchWithDeadline` closes the per-request handler after 60s, which ends listen
  streams gracefully (`resultType: complete`) and aborts any in-flight modern exchange. JSON answers
  disarm it immediately.
- Every tool registered through `toolRegistrar` is bounded at 30s (`withTimeout`,
  `AbortSignal.timeout`), returning a `timeout` tool error.
- All three MCP routes (`/api/mcp`, `/sales`, `/discovery`) export POST only; Next answers GET/DELETE
  with 405 before any key lookup.
- Regression test: `mcp-deadline.test.ts` reproduces the never-ending listen stream against the real
  SDK handler and proves the deadline closes it.
