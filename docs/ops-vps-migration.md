# Plan: move the Hermes stack from the PC to a VPS

Status: **plan only, nothing is moved.** Nothing here touches Meta or production data until Megz
says go. The Ops agent keeps this current ([`ops-agent.md`](ops-agent.md)); the facts it moves are
in [`ops-inventory.yaml`](ops-inventory.yaml).

## What has to survive the move

The Ops agent's job does not change: every service visible, on the dashboard, in the inventory.
On a VPS "visible" means **a named systemd unit with a status command and a dashboard row**, since
there is no console window. The rule "no hidden jobs" becomes "no unit or cron entry that is not in
the inventory and not reported".

## What is Windows-specific today (must be rewritten)

| Today (PC) | On the VPS |
|---|---|
| `hermes-monitor.py` uses `ctypes.windll` (`pid_alive`, console title) | `os.kill(pid, 0)`, or ask systemd (`systemctl is-active`) |
| Heals with `schtasks /run /tn Hermes_*` | `systemctl restart hermes-gateway` etc. (needs a narrow sudoers rule or user units) |
| Task Scheduler (`Hermes_Gateway`, `Hermes_Ngrok`, `Hermes_Monitor`) | systemd units `hermes-gateway`, `hermes-monitor`, `caddy` (replaces ngrok) |
| ngrok static domain → Meta webhook | Caddy with HTTPS on a gateling.com subdomain (for example `wa.gateling.com`), forwarding to :8090 |
| Paths under `C:\Users\moham\AppData\Local\hermes` | `$HERMES_HOME` (for example `/opt/hermes`), read from one config constant |
| `cls` and console output | log to journald; the dashboard is the "window" |
| Windows Python paths in `PY` | the venv's python |

The monitor, lead-alert job and patches must be **in git before the move** (they live only on the
PC today). Suggested home: a private repo or an `ops/` folder, with `monitor-config.json`
excluded and a `monitor-config.example.json` committed.

## Phases

**0. Prepare (no risk, can start now)**
1. Commit `hermes-monitor.py`, `lead-alert.py`, `start-ngrok.ps1` and the two local patches (as
   patch files) to version control. Remove secrets; keep names.
2. Make the monitor portable: one `HERMES_HOME` constant, a `platform` switch for process checks
   and healing, config for the service list. Test on the PC first (nothing changes for Megz).
3. Pick the VPS (Linux, 2 GB RAM is plenty; the earlier Oracle Always Free idea was dropped,
   choice is Megz's). Record host, region and provider in the inventory.

**1. Build the VPS beside the PC (PC stays live)**
1. Create `hermes-vps` as a new source: Megz creates a **new `ops_ingest` key** on /settings (a key
   claims its source, so the PC key cannot report as `hermes-vps`).
2. Install Hermes, restore profiles (`gatelingsales`, default), `config.yaml`, SOUL files and the
   `.env` secrets. **Megz transfers the secrets himself** (scp or paste); the agent never sees them.
3. Re-apply the **BSUID patch**; check upstream first, it may be fixed by then. The `WinError 5`
   patch is Windows-only and is not needed.
4. Run the monitor under systemd with `source.slug = hermes-vps`. Do **not** connect it to the
   WhatsApp webhook yet. The dashboard now shows both sources; `hermes-vps` should be `ok` with
   the gateway `degraded` or `down` as expected until cutover.
5. Add Caddy, point the subdomain's DNS record at the VPS (DNS is on Vercel; **ask Megz**),
   confirm HTTPS works with `curl`.

**2. Cutover (ask Megz, pick a quiet hour)**
Only one gateway may receive the Meta webhook at a time.
1. Stop the PC gateway (`Stop-ScheduledTask Hermes_Gateway` and end its process); leave the PC
   monitor running so the dashboard shows the PC as `down` on purpose.
2. Megz changes the webhook callback URL in the Meta app to the new HTTPS URL and verifies it
   (Meta change, Megz's action or explicit OK).
3. Start the gateway on the VPS. Confirm `whatsapp_cloud` is connected and send one test message
   from an admin number.
4. Check the dashboard: `hermes-vps` all `up`, lead-alert fresh, an alert WhatsApp arrives.

**3. Rollback (ready before step 2.1)**
Reverse the webhook URL in Meta back to the ngrok domain, stop the VPS gateway, `Start-ScheduledTask
Hermes_Gateway` on the PC. The PC stack is kept intact and stopped, not deleted, for at least two
weeks after cutover.

**4. Retire the PC (two weeks of clean running later)**
1. Stop and disable the PC tasks; mark `hermes-pc` retired in the inventory (the source can stay
   in the dashboard history, data ages out by itself).
2. Revoke the PC's `ops_ingest` key on /settings.
3. Update the inventory, `ops-agent.md` and the Hermes skill so paths and restart commands match
   the VPS. Remove the Windows-only runbook sections.

## Things that are easy to forget

- **Megz's personal self-chat** (Baileys bridge, `WHATSAPP_MODE=self-chat`) is a separate
  WhatsApp link. It can stay on the PC; moving it means re-pairing. Decide explicitly.
- Hermes `state.db` of the `gatelingsales` profile feeds the business metrics and the lead-alert
  job. Copy it at cutover time (or start fresh and reset `BASELINE_TS` consistently in both scripts).
- `lead-alert-state.json` stops duplicate alerts: move it with the database, otherwise Megz gets
  every chat re-alerted once.
- Backups on a VPS are not automatic: add a nightly copy of the Hermes home (profiles, config,
  `state.db`) and put it in the inventory.
- The 24-hour free-text window applies identically on the VPS; the `lead_alert` template fixes it
  on both.
- A server is reachable from the internet: SSH keys only, firewall to 22/80/443, unattended
  security updates, and note all of it in the inventory.

## Decision needed from Megz before phase 1

Provider and plan, the subdomain name, and whether the personal self-chat moves. Everything in
phase 0 can proceed without an answer.
