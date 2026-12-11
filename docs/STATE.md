# Project state: start here

Every agent and session reads this first (see `.claude/CLAUDE.md` → Context discipline).
Keep it short: current focus at the top, then an index. Update it in the same change that makes it stale.

## Current focus (since 2026-11-28)

**Read [`focus.md`](focus.md) first and run its track check before starting any work.** It is the
single source for what is active, what is parked or killed, and why.

- **Active, Line A:** inbound clients for technical-partner work (freelance marketplaces, hire-intent
  SEO on gateling.com, answering "need a developer" posts). Async only, no cold calling.
- **Killed for sales:** atelier SaaS. The discovery sprint (14–28 Nov) found no interested owners;
  the record is in [`discovery-sprint.md`](discovery-sprint.md). The existing atelier client is still served.
- **Parked:** home fitness coach app (personal idea, [`ideas/home-fitness-coach.md`](ideas/home-fitness-coach.md)),
  SEO Phase 5 (atelier), distributor build, CRM rebuild, legal entity.
- **Time:** comes in bursts (family weeks vs. free weekends). Each session ends with one clear
  next deliverable so a free weekend can start without planning.

## Index

| Area | Doc |
|---|---|
| Sales pipeline (leads, buckets, WhatsApp safety) | [`sales-pipeline.md`](sales-pipeline.md), [`sales-mcp.md`](sales-mcp.md) |
| Discovery module | [`discovery-mcp.md`](discovery-mcp.md) |
| Ops monitor (PC status panel on /dashboard, push endpoint, MCP) | [`ops-mcp.md`](ops-mcp.md), [`designs/ops-monitor.md`](designs/ops-monitor.md), [ADR-0011](decisions/adr-0011-ops-monitor-push-model.md) |
| Ops agent (owns services + dashboard; runbook, add-a-service checklist, inventory, VPS plan) | [`ops-agent.md`](ops-agent.md), [`ops-inventory.yaml`](ops-inventory.yaml), [`ops-vps-migration.md`](ops-vps-migration.md); run with `/ops` |
| Website content via MCP | [`content-mcp.md`](content-mcp.md) |
| SEO program | [`seo-program.md`](seo-program.md), [`seo-blueprint.md`](seo-blueprint.md); keyword research runs via `/seo-research`, results in [`seo-research/`](seo-research/) |
| Architecture and decisions | [`decisions/`](decisions/), [`entity-blueprint.md`](entity-blueprint.md), [`scaling-guide.md`](scaling-guide.md) |
| Background jobs | [`inngest-offload-policy.md`](inngest-offload-policy.md) |
| Media uploads | [`media-uploads.md`](media-uploads.md) |
| WhatsApp inbox, AI/human handoff, site chat | [`inbox.md`](inbox.md), [`decisions/adr-0012-whatsapp-inbox-owns-webhook.md`](decisions/adr-0012-whatsapp-inbox-owns-webhook.md), [ADR-0013](decisions/adr-0013-customer-agent-in-gateling.md) (customer agent in-app; plan: [`build/site-agent/plan.md`](build/site-agent/plan.md)) |
| Meetings integration | [`meetings-integration.md`](meetings-integration.md) |
| Deploy facts | Vercel build runs `npm run db:migrate && next build`; merged migrations apply on deploy. Branch flow `feat/*` → `main` (preview retired 2026-11-27; roll back via Vercel or `git revert`). |
