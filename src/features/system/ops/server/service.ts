import "server-only";

import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  inArray,
  isNull,
  lt,
} from "drizzle-orm";

import type { db as database } from "@/drizzle";
import {
  ApiKeysTable,
  type OpsEventLevel,
  OpsEventsTable,
  OpsReportsTable,
  OpsServicesTable,
  OpsSourcesTable,
} from "@/drizzle/schema";

import {
  type OverallState,
  overallState,
  type ServiceState,
  type SourceFreshness,
  serviceState,
  sourceFreshness,
} from "../lib/health";
import { type ReportInput, sanitizeReport } from "../lib/report-schema";

type Db = typeof database;

const REPORT_RETENTION_DAYS = 14;
const EVENT_RETENTION_DAYS = 90;
/** One prune per ~60 reports keeps the tables bounded without a cron job. */
const PRUNE_ONE_IN = 60;
/** The same reported message from the same service inside this window is one event. */
const EVENT_DEDUPE_MINUTES = 60;
const MAX_HISTORY_POINTS = 200;
/** Event kind written once per silence episode; the alert job dedupes on it. */
export const SILENCE_EVENT_KIND = "silence";
const OPEN_ISSUES_LIMIT = 20;
const DAY_MS = 24 * 60 * 60 * 1000;
/** Floors that keep a leaked push key from filling the database. */
const MIN_REPORT_INTERVAL_SECONDS = 10;
const MAX_SOURCES = 10;
const MAX_SERVICES_PER_SOURCE = 100;
const MAX_REPORTED_EVENTS_PER_HOUR = 60;
const SERVICE_RETENTION_DAYS = 7;
const PRUNE_BATCH = 5_000;

/** Why a report was refused; the route turns the code into an HTTP status. */
export class OpsIngestError extends Error {
  constructor(
    readonly code: "forbidden" | "rate_limited" | "limit",
    message: string,
  ) {
    super(message);
    this.name = "OpsIngestError";
  }
}

const iso = (date: Date | null) => date?.toISOString() ?? null;

// ─── Ingest ─────────────────────────────────────────────────────────────────

export type IngestResult = {
  sourceId: string;
  receivedAt: string;
  services: number;
  eventsCreated: number;
};

/**
 * Accepts one report: updates the source and its services, logs state changes
 * as events, stores the metrics row. The source row is locked for the
 * duration, so two reports from one source cannot race a transition check.
 */
export async function ingestReport(
  database: Db,
  input: ReportInput,
  createdBy: string,
  now: Date = new Date(),
  /** The push key making this call; null for an agent or admin session. */
  keyId: string | null = null,
): Promise<IngestResult> {
  input = sanitizeReport(input);
  const reportedAt = clampToNow(input.reportedAt, now);
  const { slug, name } = input.source;

  const result = await database.transaction(async (tx) => {
    const [known] = await tx
      .select({ id: OpsSourcesTable.id })
      .from(OpsSourcesTable)
      .where(eq(OpsSourcesTable.slug, slug))
      .limit(1);
    if (!known) {
      const [{ total } = { total: 0 }] = await tx
        .select({ total: count() })
        .from(OpsSourcesTable);
      if (total >= MAX_SOURCES) {
        throw new OpsIngestError("limit", "Too many sources.");
      }
    }
    await tx
      .insert(OpsSourcesTable)
      .values({ slug, name: name ?? slug, ingestKeyId: keyId })
      .onConflictDoNothing({ target: OpsSourcesTable.slug });
    const [source] = await tx
      .select()
      .from(OpsSourcesTable)
      .where(eq(OpsSourcesTable.slug, slug))
      .for("update");
    if (!source) throw new Error("ops source vanished during ingest");

    // One push key per source: a stolen key for another machine cannot keep
    // this one looking alive. A revoked or deleted key may be replaced.
    let ingestKeyId = source.ingestKeyId;
    if (keyId && ingestKeyId !== keyId) {
      if (ingestKeyId) {
        const [bound] = await tx
          .select({ revokedAt: ApiKeysTable.revokedAt })
          .from(ApiKeysTable)
          .where(eq(ApiKeysTable.id, ingestKeyId))
          .limit(1);
        if (bound && bound.revokedAt == null) {
          throw new OpsIngestError(
            "forbidden",
            "This source is bound to another key.",
          );
        }
      }
      ingestKeyId = keyId;
    }
    if (
      source.lastReportAt &&
      now.getTime() - source.lastReportAt.getTime() <
        MIN_REPORT_INTERVAL_SECONDS * 1000
    ) {
      throw new OpsIngestError("rate_limited", "Reporting too often.");
    }

    const events: Array<{
      serviceKey: string | null;
      level: OpsEventLevel;
      kind: string;
      message: string;
      createdBy: string;
    }> = [];

    const wasStale =
      source.lastReportAt != null &&
      sourceFreshness(source.lastReportAt, source.staleAfterSeconds, now) ===
        "stale";
    if (wasStale && source.lastReportAt) {
      const minutes = Math.round(
        (now.getTime() - source.lastReportAt.getTime()) / 60_000,
      );
      events.push({
        serviceKey: null,
        level: "info",
        kind: "recovered",
        message: `${source.name} reported again after ${minutes} min of silence.`,
        createdBy: "system",
      });
    }

    const existing = await tx
      .select()
      .from(OpsServicesTable)
      .where(eq(OpsServicesTable.sourceId, source.id));
    const previous = new Map(existing.map((s) => [s.key, s]));
    const recovered: string[] = [];
    const distinctKeys = new Set([
      ...previous.keys(),
      ...input.services.map((s) => s.key),
    ]);
    if (distinctKeys.size > MAX_SERVICES_PER_SOURCE) {
      throw new OpsIngestError("limit", "Too many services.");
    }

    for (const service of input.services) {
      const before = previous.get(service.key);
      const changed = before ? before.status !== service.status : false;
      const firstSeenBad = !before && service.status !== "up";

      if (changed || firstSeenBad) {
        const from = before ? `${before.status} → ` : "";
        const reason = service.detail ? ` (${service.detail})` : "";
        events.push({
          serviceKey: service.key,
          level:
            service.status === "down"
              ? "error"
              : service.status === "degraded"
                ? "warn"
                : "info",
          kind: service.status === "up" ? "recovered" : "transition",
          message: `${service.name}: ${from}${service.status}${reason}`,
          createdBy: "system",
        });
        if (service.status === "up") recovered.push(service.key);
      }

      const values = {
        sourceId: source.id,
        key: service.key,
        name: service.name,
        kind: service.kind,
        status: service.status,
        detail: service.detail ?? null,
        lastRunAt: service.lastRunAt
          ? clampToNow(service.lastRunAt, now)
          : null,
        lastRunOk: service.lastRunOk ?? null,
        intervalSeconds: service.intervalSeconds ?? null,
        statusChangedAt: before && !changed ? before.statusChangedAt : now,
        lastSeenAt: now,
        meta: service.meta ?? null,
      };
      await tx
        .insert(OpsServicesTable)
        .values(values)
        .onConflictDoUpdate({
          target: [OpsServicesTable.sourceId, OpsServicesTable.key],
          set: values,
        });
    }

    // A service that is up again closes its own earlier failure events.
    if (recovered.length > 0) {
      await tx
        .update(OpsEventsTable)
        .set({ ackedAt: now })
        .where(
          and(
            eq(OpsEventsTable.sourceId, source.id),
            inArray(OpsEventsTable.serviceKey, recovered),
            eq(OpsEventsTable.kind, "transition"),
            isNull(OpsEventsTable.ackedAt),
          ),
        );
    }

    // Coming back after silence closes the silence alert's open event.
    if (wasStale) {
      await tx
        .update(OpsEventsTable)
        .set({ ackedAt: now })
        .where(
          and(
            eq(OpsEventsTable.sourceId, source.id),
            eq(OpsEventsTable.kind, SILENCE_EVENT_KIND),
            isNull(OpsEventsTable.ackedAt),
          ),
        );
    }

    const [{ lastHour } = { lastHour: 0 }] = await tx
      .select({ lastHour: count() })
      .from(OpsEventsTable)
      .where(
        and(
          eq(OpsEventsTable.sourceId, source.id),
          eq(OpsEventsTable.kind, "reported"),
          gte(OpsEventsTable.at, new Date(now.getTime() - 60 * 60_000)),
        ),
      );
    let budget = MAX_REPORTED_EVENTS_PER_HOUR - lastHour;
    const seen = new Set<string>();
    for (const event of input.events) {
      if (budget <= 0 || seen.has(event.message)) continue;
      seen.add(event.message);
      const since = new Date(now.getTime() - EVENT_DEDUPE_MINUTES * 60_000);
      const [duplicate] = await tx
        .select({ id: OpsEventsTable.id })
        .from(OpsEventsTable)
        .where(
          and(
            eq(OpsEventsTable.sourceId, source.id),
            eq(OpsEventsTable.kind, "reported"),
            eq(OpsEventsTable.message, event.message),
            gte(OpsEventsTable.at, since),
          ),
        )
        .limit(1);
      if (duplicate) continue;
      events.push({
        serviceKey: event.serviceKey ?? null,
        level: event.level,
        kind: "reported",
        message: event.message,
        createdBy,
      });
      budget -= 1;
    }

    if (events.length > 0) {
      await tx
        .insert(OpsEventsTable)
        .values(events.map((e) => ({ ...e, sourceId: source.id, at: now })));
    }

    await tx.insert(OpsReportsTable).values({
      sourceId: source.id,
      reportedAt,
      receivedAt: now,
      metrics: input.metrics,
      templates: input.templates,
    });
    await tx
      .update(OpsSourcesTable)
      .set({
        lastReportAt: now,
        ingestKeyId,
      })
      .where(eq(OpsSourcesTable.id, source.id));

    return {
      sourceId: source.id,
      receivedAt: now.toISOString(),
      services: input.services.length,
      eventsCreated: events.length,
    };
  });

  if (Math.random() < 1 / PRUNE_ONE_IN) await prune(database, now);
  return result;
}

function clampToNow(value: string | undefined, now: Date): Date {
  if (!value) return now;
  const parsed = new Date(value);
  return parsed.getTime() > now.getTime() ? now : parsed;
}

async function prune(database: Db, now: Date): Promise<void> {
  try {
    // Bounded batches: a big backlog is cleared over several reports.
    const oldReports = database
      .select({ id: OpsReportsTable.id })
      .from(OpsReportsTable)
      .where(
        lt(
          OpsReportsTable.receivedAt,
          new Date(now.getTime() - REPORT_RETENTION_DAYS * DAY_MS),
        ),
      )
      .limit(PRUNE_BATCH);
    await database
      .delete(OpsReportsTable)
      .where(inArray(OpsReportsTable.id, oldReports));
    const oldEvents = database
      .select({ id: OpsEventsTable.id })
      .from(OpsEventsTable)
      .where(
        lt(
          OpsEventsTable.at,
          new Date(now.getTime() - EVENT_RETENTION_DAYS * DAY_MS),
        ),
      )
      .limit(PRUNE_BATCH);
    await database
      .delete(OpsEventsTable)
      .where(inArray(OpsEventsTable.id, oldEvents));
    await database
      .delete(OpsServicesTable)
      .where(
        lt(
          OpsServicesTable.lastSeenAt,
          new Date(now.getTime() - SERVICE_RETENTION_DAYS * DAY_MS),
        ),
      );
  } catch (error) {
    // Housekeeping must never fail a report.
    console.error("[ops] prune failed", error);
  }
}

// ─── Read ───────────────────────────────────────────────────────────────────

export type OpsEventView = {
  id: string;
  sourceSlug: string;
  serviceKey: string | null;
  level: OpsEventLevel;
  kind: string;
  message: string;
  at: string;
  createdBy: string;
  acknowledged: boolean;
};

export type OpsServiceView = {
  key: string;
  name: string;
  kind: string;
  /** What to trust: the reported status, or `unknown`/`late` from silence. */
  state: ServiceState;
  reportedStatus: "up" | "degraded" | "down";
  detail: string | null;
  lastRunAt: string | null;
  lastRunOk: boolean | null;
  intervalSeconds: number | null;
  statusChangedAt: string;
  lastSeenAt: string;
  meta: Record<string, string | number | boolean | null> | null;
};

export type OpsSourceView = {
  slug: string;
  name: string;
  freshness: SourceFreshness;
  overall: OverallState;
  staleAfterSeconds: number;
  lastReportAt: string | null;
  lastReportAgeSeconds: number | null;
  services: OpsServiceView[];
  metrics: Record<string, number>;
  templates: Array<{ name: string; status: string }>;
  openIssues: OpsEventView[];
};

export type OpsOverview = { now: string; sources: OpsSourceView[] };

export async function getOverview(
  database: Db,
  now: Date = new Date(),
): Promise<OpsOverview> {
  const sources = await database
    .select()
    .from(OpsSourcesTable)
    .orderBy(asc(OpsSourcesTable.name));
  if (sources.length === 0) return { now: now.toISOString(), sources: [] };

  const ids = sources.map((s) => s.id);
  const [services, reports, issueLists] = await Promise.all([
    database
      .select()
      .from(OpsServicesTable)
      .where(inArray(OpsServicesTable.sourceId, ids))
      .orderBy(asc(OpsServicesTable.name)),
    // Newest report per source: bounded by the source count, not by history.
    database
      .selectDistinctOn([OpsReportsTable.sourceId])
      .from(OpsReportsTable)
      .where(inArray(OpsReportsTable.sourceId, ids))
      .orderBy(OpsReportsTable.sourceId, desc(OpsReportsTable.receivedAt)),
    // Per source, so one noisy source cannot bury another's issues.
    Promise.all(
      ids.map((sourceId) =>
        database
          .select()
          .from(OpsEventsTable)
          .where(
            and(
              eq(OpsEventsTable.sourceId, sourceId),
              inArray(OpsEventsTable.level, ["warn", "error"]),
              isNull(OpsEventsTable.ackedAt),
            ),
          )
          .orderBy(desc(OpsEventsTable.at))
          .limit(OPEN_ISSUES_LIMIT),
      ),
    ),
  ]);
  const issues = issueLists.flat();

  const slugById = new Map(sources.map((s) => [s.id, s.slug]));

  return {
    now: now.toISOString(),
    sources: sources.map((source) => {
      const freshness = sourceFreshness(
        source.lastReportAt,
        source.staleAfterSeconds,
        now,
      );
      const serviceViews = services
        .filter((s) => s.sourceId === source.id)
        .map((s): OpsServiceView => {
          // A service the reports stopped mentioning goes unknown on its own.
          const own =
            freshness === "fresh"
              ? sourceFreshness(s.lastSeenAt, source.staleAfterSeconds, now)
              : freshness;
          return {
            key: s.key,
            name: s.name,
            kind: s.kind,
            state: serviceState(s, own, now),
            reportedStatus: s.status,
            detail: s.detail,
            lastRunAt: iso(s.lastRunAt),
            lastRunOk: s.lastRunOk,
            intervalSeconds: s.intervalSeconds,
            statusChangedAt: s.statusChangedAt.toISOString(),
            lastSeenAt: s.lastSeenAt.toISOString(),
            meta: s.meta,
          };
        });
      const report = reports.find((r) => r.sourceId === source.id);
      return {
        slug: source.slug,
        name: source.name,
        freshness,
        overall: overallState(
          freshness,
          serviceViews.map((s) => s.state),
        ),
        staleAfterSeconds: source.staleAfterSeconds,
        lastReportAt: iso(source.lastReportAt),
        lastReportAgeSeconds: source.lastReportAt
          ? Math.round((now.getTime() - source.lastReportAt.getTime()) / 1000)
          : null,
        services: serviceViews,
        metrics: report?.metrics ?? {},
        templates: report?.templates ?? [],
        openIssues: issues
          .filter((e) => e.sourceId === source.id)
          .slice(0, OPEN_ISSUES_LIMIT)
          .map((e) => toEventView(e, slugById.get(e.sourceId) ?? source.slug)),
      };
    }),
  };
}

export type ListEventsInput = {
  sourceSlug?: string;
  level?: OpsEventLevel;
  hours: number;
  unacknowledgedOnly: boolean;
  limit: number;
};

export async function listEvents(
  database: Db,
  input: ListEventsInput,
  now: Date = new Date(),
): Promise<OpsEventView[]> {
  const since = new Date(now.getTime() - input.hours * 60 * 60 * 1000);
  const rows = await database
    .select({ event: OpsEventsTable, slug: OpsSourcesTable.slug })
    .from(OpsEventsTable)
    .innerJoin(OpsSourcesTable, eq(OpsSourcesTable.id, OpsEventsTable.sourceId))
    .where(
      and(
        gte(OpsEventsTable.at, since),
        input.sourceSlug
          ? eq(OpsSourcesTable.slug, input.sourceSlug)
          : undefined,
        input.level ? eq(OpsEventsTable.level, input.level) : undefined,
        input.unacknowledgedOnly ? isNull(OpsEventsTable.ackedAt) : undefined,
      ),
    )
    .orderBy(desc(OpsEventsTable.at))
    .limit(input.limit);
  return rows.map((r) => toEventView(r.event, r.slug));
}

export type MetricPoint = {
  at: string;
  metrics: Record<string, number>;
  templates: Array<{ name: string; status: string }>;
};

/** The metrics trend for one source, thinned to at most 200 points. */
export async function getHistory(
  database: Db,
  input: { sourceSlug: string; hours: number },
  now: Date = new Date(),
): Promise<MetricPoint[]> {
  const since = new Date(now.getTime() - input.hours * 60 * 60 * 1000);
  const rows = await database
    .select({
      at: OpsReportsTable.receivedAt,
      metrics: OpsReportsTable.metrics,
      templates: OpsReportsTable.templates,
    })
    .from(OpsReportsTable)
    .innerJoin(
      OpsSourcesTable,
      eq(OpsSourcesTable.id, OpsReportsTable.sourceId),
    )
    .where(
      and(
        eq(OpsSourcesTable.slug, input.sourceSlug),
        gte(OpsReportsTable.receivedAt, since),
      ),
    )
    .orderBy(asc(OpsReportsTable.receivedAt))
    // Bounded read: 14 days at one report a minute is 20k rows, so cap hard.
    .limit(5_000);
  const step = Math.ceil(rows.length / MAX_HISTORY_POINTS) || 1;
  return rows
    .filter((_, index) => index % step === 0)
    .map((r) => ({
      at: r.at.toISOString(),
      metrics: r.metrics,
      templates: r.templates,
    }));
}

// ─── Write (owner or agent) ─────────────────────────────────────────────────

export async function addNote(
  database: Db,
  input: {
    sourceSlug: string;
    level: OpsEventLevel;
    message: string;
    serviceKey?: string;
  },
  createdBy: string,
  now: Date = new Date(),
): Promise<OpsEventView | null> {
  const [source] = await database
    .select({ id: OpsSourcesTable.id, slug: OpsSourcesTable.slug })
    .from(OpsSourcesTable)
    .where(eq(OpsSourcesTable.slug, input.sourceSlug))
    .limit(1);
  if (!source) return null;
  const [row] = await database
    .insert(OpsEventsTable)
    .values({
      sourceId: source.id,
      serviceKey: input.serviceKey ?? null,
      level: input.level,
      kind: "note",
      message: input.message,
      createdBy,
      at: now,
    })
    .returning();
  return row ? toEventView(row, source.slug) : null;
}

/** Marks events as handled so they leave the open-issues list. */
export async function acknowledgeEvents(
  database: Db,
  eventIds: string[],
  now: Date = new Date(),
): Promise<{ acknowledged: number }> {
  if (eventIds.length === 0) return { acknowledged: 0 };
  const rows = await database
    .update(OpsEventsTable)
    .set({ ackedAt: now })
    .where(
      and(inArray(OpsEventsTable.id, eventIds), isNull(OpsEventsTable.ackedAt)),
    )
    .returning({ id: OpsEventsTable.id });
  return { acknowledged: rows.length };
}

function toEventView(
  event: typeof OpsEventsTable.$inferSelect,
  sourceSlug: string,
): OpsEventView {
  return {
    id: event.id,
    sourceSlug,
    serviceKey: event.serviceKey,
    level: event.level,
    kind: event.kind,
    message: event.message,
    at: event.at.toISOString(),
    createdBy: event.createdBy,
    acknowledged: event.ackedAt != null,
  };
}

export type SilentSource = {
  id: string;
  slug: string;
  name: string;
  lastReportAt: Date;
  silentMinutes: number;
};

/**
 * Sources that went silent and have not been alerted about yet. One alert per
 * silence episode: an episode ends when the source reports again, so a
 * "silence" event newer than the last report means it was already handled.
 * Sources that never reported are not silent, they are new.
 */
export async function findUnalertedSilentSources(
  db: Db,
  now: Date = new Date(),
): Promise<SilentSource[]> {
  const sources = await db.select().from(OpsSourcesTable);
  const silent: SilentSource[] = [];
  for (const source of sources) {
    if (
      !source.lastReportAt ||
      sourceFreshness(source.lastReportAt, source.staleAfterSeconds, now) !==
        "stale"
    ) {
      continue;
    }
    const [alreadyAlerted] = await db
      .select({ id: OpsEventsTable.id })
      .from(OpsEventsTable)
      .where(
        and(
          eq(OpsEventsTable.sourceId, source.id),
          eq(OpsEventsTable.kind, SILENCE_EVENT_KIND),
          gte(OpsEventsTable.at, source.lastReportAt),
        ),
      )
      .limit(1);
    if (alreadyAlerted) continue;
    silent.push({
      id: source.id,
      slug: source.slug,
      name: source.name,
      lastReportAt: source.lastReportAt,
      silentMinutes: Math.round(
        (now.getTime() - source.lastReportAt.getTime()) / 60_000,
      ),
    });
  }
  return silent;
}

/** Logs that the owner was alerted; it stays open on the dashboard until the source returns or is acknowledged. */
export async function recordSilenceAlert(
  db: Db,
  source: SilentSource,
  now: Date = new Date(),
): Promise<void> {
  await db.insert(OpsEventsTable).values({
    sourceId: source.id,
    serviceKey: null,
    level: "error",
    kind: SILENCE_EVENT_KIND,
    message: `${source.name} has been silent for ${source.silentMinutes} min; owner alerted by email.`,
    at: now,
    createdBy: "system",
  });
}
