# ADR-0011: Ops monitor: the PC pushes status to gateling.com

- **Date:** 2026-12-03
- **Status:** accepted

## Context
The owner runs business tools on a Windows PC (Hermes: a WhatsApp gateway, an ngrok tunnel, a
lead-alert job, all watched by a visible "Hermes Monitor" window). They want to open
gateling.com's `/dashboard` and see whether that PC and those services are healthy, plus the
essential business numbers, and they want AI agents to read and write the same data. They treat
gateling.com and its database as the operations command center and rejected a side schema created
directly in production: the structure must come through drizzle migrations like everything else.

## Decision
We will store ops data in four drizzle-managed tables (`ops_sources`, `ops_services`,
`ops_reports`, `ops_events`); the PC **pushes** a JSON report to `POST /api/ops/report` about once
a minute with an API key of the new `ops_ingest` scope (push only, reads nothing). A new `ops` MCP
server (`/api/mcp/ops`, scope `ops`) exposes the same data to agents through the tRPC procedures
the dashboard uses. A panel on `/dashboard` shows it, admin only. Silence is judged at read time
(stale after 300 s), and a service that recovers closes its own failure events.

## Alternatives considered
- **A hand-made `hermes_monitor` schema in the production database:** rejected by the owner; bypasses migrations, review and the app's access rules.
- **Pull model (the site polls the PC through ngrok):** exposes the PC, fails exactly when the tunnel is the thing that broke, and needs a second secret.
- **Extend the sales MCP server:** wrong audience and scope; a sales key reads customer phone numbers, an ops key must not.
- **One scope for push and read:** the key on the PC would then read the whole log; two scopes keep the PC key write-only.
- **Alert on silence from a cron:** useful later (needs a notification channel); out of scope now, silence is shown on the dashboard and via MCP.

## Consequences
Adding another monitored machine needs no code (a new `source.slug` in its first report). The site
holds a small, bounded history (reports 14 days, events 90 days, pruned on ingest). Monitored
machines must never send secrets or customer data; the guide says so and the schema only accepts
numbers, short strings and statuses. Rate limits come from the existing API-key layer.
