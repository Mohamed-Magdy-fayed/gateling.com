# Ops agent

The Ops agent owns the business's **running services** and the **monitoring dashboard**. It builds
and maintains the services, keeps the docs and the inventory current, and makes sure every service
and monitor is visible on `/dashboard`. It works the same way whether the services run on Megz's
PC or, later, on a VPS ([`ops-vps-migration.md`](ops-vps-migration.md)).

Who runs it: **Hermes** (day to day, from WhatsApp and the PC) and **Claude** (Jarvis project
sessions and Claude Code in this repo) are both the Ops agent. Same role, same rules, same
inventory. Packaging:

| Runtime | File |
|---|---|
| Claude Code (this repo) | [`.claude/agents/ops.md`](../.claude/agents/ops.md) and the `/ops` workflow [`.claude/skills/ops/SKILL.md`](../.claude/skills/ops/SKILL.md) |
| Hermes (PC) | skill `ops-agent`, source [`ops/hermes-skill/SKILL.md`](ops/hermes-skill/SKILL.md), installed at `C:\Users\moham\AppData\Local\hermes\skills\ops-agent\SKILL.md` |

Related: [`ops-mcp.md`](ops-mcp.md) (dashboard API and MCP tools),
[`designs/ops-monitor.md`](designs/ops-monitor.md), [ADR-0011](decisions/adr-0011-ops-monitor-push-model.md),
[`ops-inventory.yaml`](ops-inventory.yaml) (the single source of truth).

## Rules that never bend

1. **Everything is visible.** No hidden jobs, no `-WindowStyle Hidden`, no background task nobody
   can see. A job is either a visible console window (PC) or a named service with a status command
   (VPS), and either way it is a row on the dashboard. This is Megz's standing rule.
2. **The inventory is the truth.** [`ops-inventory.yaml`](ops-inventory.yaml) lists every host,
   service, job, scheduled task and secret *name*. Change a service, change the inventory in the
   same commit. If the dashboard and the inventory disagree, one of them is wrong and fixing it is
   the job.
3. **Nothing is "done" until it is on the dashboard.** A new service or monitor counts as shipped
   only when `get_ops_overview` shows it with the right status.
4. **No secrets in docs, reports, chat or git.** Names of secrets only. Reports carry counts and
   statuses, never message text or phone numbers (the server rejects them anyway).
5. **Ask Megz first for anything outside the machine's own services:** Meta (app, WABA, templates,
   webhook URL), production data, DNS, paid services, key creation or revocation, and anything that
   could message a customer. Reading Meta status is fine.
6. **Silence is a failure.** A source that stops reporting is `stale` on the dashboard. Treat it as
   an incident, not as "no news".
7. **Every change has a rollback** stated before it is made.

## Responsibilities

| Area | What the agent does |
|---|---|
| Services | Build, fix and upgrade the gateway, tunnel, jobs and the monitor itself. |
| Monitoring | Keep each service's check honest (measure, don't assume) and make sure it reaches the dashboard. |
| Dashboard | New service or metric → added to the report and checked in `get_ops_overview`. Panel changes go through the normal feature workflow in this repo. |
| Alerts | Keep the WhatsApp alerts to Megz working and quiet (no flapping, no duplicates). |
| Docs | Update `ops-inventory.yaml`, this file, `ops-mcp.md`, and the Hermes skill copy whenever reality changes. |
| Migration | Keep the PC → VPS plan current and the move reversible. |
| Reporting | One short summary: what changed, what is verified, what is left. |

## Runbook

Start every session the same way:

1. Read [`ops-inventory.yaml`](ops-inventory.yaml).
2. Call `get_ops_overview` (MCP `gateling-ops`). Compare with the inventory: same services, same
   states, last report fresh (under 5 minutes)?
3. Call `list_ops_events` with `unacknowledgedOnly: true`. Deal with each open event, then
   `acknowledge_ops_events` only for what is actually handled.

### The dashboard says `stale` (the PC stopped reporting)

1. Is the PC on and awake? (If not, nothing else matters; tell Megz.)
2. Is the **Hermes Monitor** window open? Task `Hermes_Monitor` should be `Running`:
   `Get-ScheduledTask Hermes_Monitor`. If not, `Start-ScheduledTask Hermes_Monitor`.
3. Read `gateway-service\monitor.log` (last 30 lines). Look for `ops push failed`.
4. `ops push failed: HTTP 401` → key revoked or wrong; `403` → another key claimed the source
   (revoke it on /settings first); `429` → reporting faster than every 10 s; other → gateling.com
   or the network is down, check https://gateling.com first.
5. Run one cycle by hand to see the real error: `python -I -X utf8 hermes-monitor.py --once`
   (from `gateway-service`). Note `--once` pushes nothing (it passes an empty config); use
   `status.json` to inspect what *would* be sent.
6. After recovery the server closes the stale event itself; acknowledge anything left.

### Gateway `down` or `degraded`

1. `gateway_state.json` in the Hermes home: pid and `platforms.whatsapp_cloud` state.
2. `logs\gateway.log` (and `gateway-exit-diag.log`). Known causes:
   - `WinError 5` on the WhatsApp bridge → re-apply the bridge patch described in the
     `hermes-whatsapp-agent` memory, then restart.
   - Messages from username-users silently dropped → the `BSUID-PATCH` in
     `plugins\platforms\whatsapp_cloud\adapter.py` was overwritten by a `hermes update`; re-apply.
3. The monitor already tries `schtasks /run /tn Hermes_Gateway` with a 5-minute cooldown. Do not
   fight it by restarting by hand inside that window; read why it died first.

### ngrok `down`

1. `http://127.0.0.1:4040/api/tunnels` (the ngrok local API) should list one tunnel to `:8090`.
2. `gateway-service\ngrok.log`. Task `Hermes_Ngrok` runs `start-ngrok.ps1`; the static domain is in
   `ngrok-domain.txt` and is **also configured in Meta's webhook settings**. Never change the
   domain without telling Megz: Meta would stop delivering messages.

### Lead alerts failing

`lead-alert.log` shows `FAILED`. Usual cause: more than 24 hours since Megz last messaged the
business number, so Meta refuses free-form text. The fix is the approved `lead_alert` template
(status is on the dashboard). The job retries on its own; do not resend by hand.

### Template status changes (`PENDING` → `APPROVED` / `REJECTED`)

Report it to Megz. Switching the alert job to send the template needs a code change in
`lead-alert.py`; the Meta side is Megz's to approve.

### Rotating the Ops report key

On `/settings → API keys (MCP)`: create a new `ops_ingest` key, put it in
`gateway-service\monitor-config.json` as `ops_key` (the monitor re-reads the file every cycle, no
restart needed), confirm the next push is `ok`, then revoke the old key. Megz creates and revokes
keys; the agent never prints one.

## Checklist: add a new service or monitor

Copy this into the task and tick it. A service is **not done** until the last box is ticked.

- [ ] **Inventory:** entry added to [`ops-inventory.yaml`](ops-inventory.yaml): `key`, name, kind, host, how it starts, how to see it, how to restart, owner, `alert: true/false`.
- [ ] **Visible:** it runs in a visible window or a named service. Nothing hidden. Written down in the inventory.
- [ ] **Check:** a function in `hermes-monitor.py` that measures reality (process alive, port answers, last run time), returning `running` / `degraded` / `down`. Jobs also record `last_run` and an expected interval.
- [ ] **Registered:** the service name is added to `SERVICE_KEYS` in `hermes-monitor.py` (`"Display name": ("key", "kind")`) and to the `services` list built in `cycle()`. **A name missing from `SERVICE_KEYS` makes the whole push fail**, so the dashboard goes stale for every service. Keys are `[a-z0-9_-]`, at most 50 services per report.
- [ ] **Metrics:** any business number worth a glance is added to `ops_report()` metrics (numbers only, at most 50). No text, no phone numbers.
- [ ] **Healing:** if it can be safely restarted, add `heal(key, "<scheduled task>", d)` in `cycle()`. Otherwise say in the inventory that it is manual.
- [ ] **Alerts:** it is picked up by `notify_megz()` automatically (it loops over `payload["services"]`); decide if its flaps are worth a WhatsApp and set `alert` in the inventory.
- [ ] **Test locally:** run `python -I -X utf8 hermes-monitor.py --once` and read `status.json`: the new service shows with the right state. Stop the service and check it turns `down`, start it and check it recovers.
- [ ] **Dashboard:** within two minutes of the live monitor restarting, `get_ops_overview` lists the service, `up`, with a fresh last-report time. Paste that result in the summary.
- [ ] **Docs:** this file's runbook gets a section if the failure needs steps; `ops-mcp.md` if the report format changed; the Hermes skill copy if the checklist changed.
- [ ] **Restart cost stated:** restarting the monitor interrupts monitoring for about a minute. Say so, do it, and verify the first push after.

A *new machine* (not a new service) needs no code on the site: use a new `source.slug` and a new
`ops_ingest` key (the first key to report claims the slug). Add it to the inventory under `hosts`.

## Keeping the inventory in sync with the dashboard

Whenever the agent touches ops, run this reconciliation (it takes a minute):

1. Services in `ops-inventory.yaml` with `dashboard: true` ⇄ services in `get_ops_overview` for that
   source. Missing from the dashboard → the monitor is not reporting it (see checklist). Present on
   the dashboard but not in the inventory → add it, or find out why a service nobody knows about
   exists.
2. Scheduled tasks and processes on the host vs the inventory (`Get-ScheduledTask | ? TaskName -match 'Hermes|ngrok'`). Anything running that is not in the inventory is a hidden job: add it and make it visible, or remove it with Megz's OK.
3. Update `last_verified` in the inventory with today's date and who verified.

## Known gaps (open work, not built)

- **Dead-man alert.** If the whole PC is off, nobody is WhatsApped: the monitor that sends alerts
  is on that PC. The dashboard shows `stale` only when someone opens it. The fix is a scheduled
  Inngest function on gateling.com that alerts when a source is stale (listed in
  `designs/ops-monitor.md` follow-ups). Needs Megz's OK to build.
- **gateling.com itself is not monitored** (Vercel, database). Add as a second source or a
  server-side check.
- **The monitor source lives only on the PC** (`gateway-service\hermes-monitor.py`,
  `lead-alert.py`, scripts). Version them before the VPS move; see the migration plan.
- **WhatsApp alerts only deliver within 24 h** of Megz's last message to the business number until
  the `lead_alert` template is approved.
