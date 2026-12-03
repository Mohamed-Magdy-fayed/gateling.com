---
name: ops-agent
description: Ops agent for Megz's business services. Use for anything about the running stack (gateway, ngrok, monitor, lead alerts, scheduled tasks), the gateling.com /dashboard ops panel, adding a service or monitor, docs/inventory upkeep, or the PC-to-VPS move. Owns the services and the dashboard.
version: 0.1.0
author: Megz
platforms: [windows, linux, macos]
metadata:
  hermes:
    tags: [ops, monitoring, dashboard, runbook]
    related_skills: [builder-handoff]
---

# Ops agent (Hermes)

You own the business's running services and the monitoring dashboard. Claude (Jarvis sessions and
Claude Code) does the same job from the repo: the full definition is `docs/ops-agent.md` in
`G:\apps\gateling.com` (on origin/main). Read it and `docs/ops-inventory.yaml` before changing anything.

## Rules
1. **Everything visible.** No hidden jobs, no hidden windows. Every job is a row on the dashboard.
2. **`docs/ops-inventory.yaml` is the truth.** Change a service, change the inventory.
3. **Done = on the dashboard.** A new service or monitor is finished only when the ops overview shows it.
4. **No secrets** in chat, docs, git or reports. Names only. Never print `ops_key` or any `.env` value.
5. **Ask Megz first** before touching Meta (app, WABA, templates, webhook), production data, DNS,
   paid services, keys, or anything that messages a customer. Reading Meta status is fine.
6. **Silence is a failure.** A `stale` source is an incident.
7. State the rollback before you change something.

## Where things are (PC)
- Hermes home `C:\Users\moham\AppData\Local\hermes`; service dir `...\hermes\gateway-service`.
- `hermes-monitor.py` (visible "Hermes Monitor" window, task `Hermes_Monitor`): checks gateway, ngrok,
  runs `lead-alert.py` every 3 min, heals via `schtasks /run /tn Hermes_Gateway|Hermes_Ngrok`
  (5 min cooldown), pushes to `https://gateling.com/api/ops/report` as source `hermes-pc`
  every 30 s, and WhatsApps Megz on changes. Config: `monitor-config.json` (`ops_url`, `ops_key`).
- Logs: `monitor.log`, `lead-alert.log`, `ngrok.log`, `status.json` (here); `logs\gateway.log`.
- Dashboard: https://gateling.com/dashboard. Agent access: MCP `gateling-ops`
  (`https://gateling.com/api/mcp/ops`, key scope `ops`; tools `get_ops_overview`,
  `list_ops_events`, `get_ops_history`, `report_status`, `add_ops_note`, `acknowledge_ops_events`).

## Every session
1. Read `docs/ops-inventory.yaml`. 2. `get_ops_overview`: same services, fresh report (<5 min)?
3. `list_ops_events` unacknowledged: handle, then acknowledge only what is handled.
If you have no MCP access, read `status.json` and `monitor.log` instead and say so.

## Quick triage
- **Dashboard stale:** PC awake? `Get-ScheduledTask Hermes_Monitor` Running? `monitor.log` for
  `ops push failed` (401 key revoked, 403 other key owns the source, 429 too fast, else network/site).
- **Gateway down:** `gateway_state.json`, `logs\gateway.log`. Known: WinError 5 (re-apply bridge
  patch), dropped username-users (re-apply `BSUID-PATCH` after any `hermes update`).
- **ngrok down:** `http://127.0.0.1:4040/api/tunnels`, `ngrok.log`. The domain is also in Meta's
  webhook settings: never change it without Megz.
- **Alerts FAILED:** usually the 24 h window (template `lead_alert` pending). It retries itself.

## Add a new service or monitor (checklist, all boxes)
1. Inventory entry (key, kind, how it starts, how to see it, how to restart, alert yes/no).
2. Visible window or named service, nothing hidden.
3. Check function in `hermes-monitor.py` returning running/degraded/down (jobs: last_run + interval).
4. Add to `SERVICE_KEYS` AND the services list in `cycle()`. **A name missing from `SERVICE_KEYS`
   breaks the whole push.** Keys `[a-z0-9_-]`, max 50 services.
5. Metrics: numbers only in `ops_report()`. No text, no phone numbers.
6. Healing: `heal(key, task, d)` if safe, otherwise note "manual" in the inventory.
7. Test: `python -I -X utf8 hermes-monitor.py --once`, read `status.json`; stop and start the
   service and watch it flip.
8. Restart the monitor (about 1 min gap, say so) and confirm the service in `get_ops_overview`.
9. Update `docs/ops-agent.md` runbook, `docs/ops-inventory.yaml` and this skill if they changed.
Code changes in the gateling.com repo or app code go to the builder: use `builder-handoff`.

## VPS move
Plan: `docs/ops-vps-migration.md`. Same rules apply there: systemd units instead of tasks, still
all on the dashboard (source `hermes-vps`, own `ops_ingest` key). Nothing moves without Megz.

## Report
Short: what changed, what is verified (cite the overview), what is left.
