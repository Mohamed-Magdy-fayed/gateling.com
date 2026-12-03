# Design: Ops monitor (PC status on /dashboard)

Date 2026-12-03 · decision record: [ADR-0011](../decisions/adr-0011-ops-monitor-push-model.md) · operating guide: [`ops-mcp.md`](../ops-mcp.md)

## Problem
The owner's business tools run on one Windows PC. If the WhatsApp gateway, the tunnel or the
lead-alert job stops, inbound leads go unanswered and nobody notices. They want to open
`/dashboard` and see, at a glance: is everything running, when did it last run, how many chats and
alerts today, is the Meta template approved, and *has the PC stopped reporting*. They also want AI
agents to read and write the same data.

## Plan review (what the lenses changed)
Reviewed as product, engineering and design before building (the YC "autoplan" skill from gstack
is not installed in this environment, so these lenses were applied by hand).

- **Product:** the premise is "tell me when something is wrong without me looking". A dashboard
  alone only helps when he opens it; silence detection and open issues make the panel
  self-explanatory. Notifications on silence are the obvious next step (see Follow-ups), not v1.
- **Engineering:** a push model works through NAT and a dead tunnel; judging silence at read time
  avoids needing a cron. One locked source row per ingest serialises transition detection. Two key
  scopes keep the PC's key write-only. Everything bounded: body 64 KB, ≤50 services, ≤50 metrics,
  ≤20 events, strings capped, history pruned.
- **Design:** one panel, one focal point (the overall state pill), staleness as a red banner
  rather than a quiet timestamp, `unknown` instead of a stale green, every state styled (empty,
  loading, error, stale, no issues). Basic on purpose.

## Data
| Table | One row per | Notes |
|---|---|---|
| `ops_sources` | monitored machine | created by its first report; `staleAfterSeconds` default 300 |
| `ops_services` | (source, key) | latest status, detail, last run, interval; overwritten each report |
| `ops_reports` | accepted report | `metrics` jsonb (name → number), `templates` jsonb; kept 14 days |
| `ops_events` | state change / note | `info`/`warn`/`error`, acknowledged flag; kept 90 days |

## Flow
```
PC monitor ──POST /api/ops/report (ops_ingest key, ~1/min)──► ingestReport() ─► 4 tables
Agent ◄──────────────── /api/mcp/ops (ops key) ───────────────► tRPC ops.* ─────┘
Owner ◄── /dashboard OpsStatusCard (admin, refetch 30 s) ─────► tRPC ops.overview
```

## Follow-ups (not built)
- ~~Alert on silence~~ built: `ops-silence-alert` emails once per outage (see `ops-mcp.md`). Still open: alert on a `critical` state from the site.
- Per-metric sparklines on the panel from `get_ops_history` data.
- More sources (the production site, Vercel cron health) reporting through the same endpoint.
