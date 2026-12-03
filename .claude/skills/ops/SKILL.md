---
name: ops
description: Workflow for the business's running services and the ops dashboard. Use for the Hermes gateway, ngrok, the PC monitor, lead alerts, scheduled tasks, adding a service or monitor to /dashboard, ops docs and inventory, or the PC-to-VPS move.
---

# Workflow: Ops (services and dashboard)

**Entry criteria:** anything about what runs on the PC (or later the VPS) and whether the dashboard
shows it. **Primary role:** `ops` agent. Full definition: `docs/ops-agent.md`.

## Phases

### 1. Orient (always)
- Read `docs/ops-inventory.yaml`.
- `get_ops_overview` on the `gateling-ops` MCP (`https://gateling.com/api/mcp/ops`, key scope `ops`). Compare to the inventory; check the last report is under 5 minutes old.
- `list_ops_events` with `unacknowledgedOnly`. If the MCP is not connected, say so and read `status.json` and `monitor.log` on the PC (`C:\Users\moham\AppData\Local\hermes\gateway-service`).

### 2. Act
- **Incident** (stale, down, failing): follow the matching section of the runbook in `docs/ops-agent.md`; if production is affected beyond the PC stack, switch to `/incident`.
- **New service or monitor:** follow the "add a new service" checklist in `docs/ops-agent.md`, every box.
- **Dashboard or API change in this repo:** that is application code: use `/feature` or `/bugfix`, keep `docs/ops-mcp.md` current.
- **VPS move:** `docs/ops-vps-migration.md`; phases are sequential and Megz approves each one that touches Meta, DNS or cutover.

### 3. Verify
- The change is visible in `get_ops_overview` with the right status and a fresh report. Quote the result.
- Inventory reconciled with the host (`Get-ScheduledTask`, running processes): nothing running that is not listed.

### 4. Close
- `docs/ops-inventory.yaml` (`last_verified`), `docs/ops-agent.md`, `docs/ops-mcp.md` and the Hermes skill copy (`docs/ops/hermes-skill/SKILL.md`, installed in the Hermes `skills\ops-agent\`) updated in the same change.
- Summary: what changed, what is verified, what is left, rollback path.

## Hard rules
No hidden jobs. No secrets anywhere (names only; never print the ops key). Ask Mohamed before touching Meta, production data, DNS, paid services or keys, or anything that messages a customer.

**Done means:** visible on the dashboard, in the inventory, documented, reversible.
