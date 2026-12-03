import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import {
  ApiKeysTable,
  OpsEventsTable,
  OpsReportsTable,
  OpsServicesTable,
  OpsSourcesTable,
} from "@/drizzle/schema";
import { connectTestDb, describeWithDb } from "@/test/test-db";

import { reportSchema } from "../lib/report-schema";
import {
  acknowledgeEvents,
  addNote,
  findUnalertedSilentSources,
  getHistory,
  getOverview,
  ingestReport,
  listEvents,
  OpsIngestError,
  recordSilenceAlert,
} from "./service";

type Db = Parameters<typeof ingestReport>[0];

const t0 = new Date("2026-12-03T10:00:00Z");
const after = (seconds: number) => new Date(t0.getTime() + seconds * 1000);

function report(
  services: Array<{
    key: string;
    status: "up" | "degraded" | "down";
    detail?: string;
    lastRunAt?: string;
    intervalSeconds?: number;
  }>,
  extra: Record<string, unknown> = {},
) {
  return reportSchema.parse({
    source: { slug: "hermes-pc", name: "Megz PC" },
    services: services.map((s) => ({ name: s.key, ...s })),
    metrics: { chatsToday: 4, alertsFailed: 0 },
    templates: [{ name: "lead_alert", status: "PENDING" }],
    ...extra,
  });
}

/** Runs against TEST_DATABASE_URL only; skipped otherwise (see src/test/test-db.ts). */
describeWithDb("ops service (database)", () => {
  let db: Db;
  let close: () => Promise<void>;

  beforeAll(() => {
    const conn = connectTestDb();
    db = conn.db as unknown as Db;
    close = conn.close;
  });
  afterAll(async () => close());
  beforeEach(async () => {
    await db.delete(OpsSourcesTable); // cascades to services, reports, events
  });

  it("creates the source on the first report and shows it fresh", async () => {
    await ingestReport(
      db,
      report([{ key: "gateway", status: "up" }]),
      "pc",
      t0,
    );
    const overview = await getOverview(db, after(30));
    const source = overview.sources[0];
    expect(source?.name).toBe("Megz PC");
    expect(source?.freshness).toBe("fresh");
    expect(source?.overall).toBe("ok");
    expect(source?.metrics).toEqual({ chatsToday: 4, alertsFailed: 0 });
    expect(source?.templates).toEqual([
      { name: "lead_alert", status: "PENDING" },
    ]);
  });

  it("judges silence at read time: stale source, services unknown", async () => {
    await ingestReport(
      db,
      report([{ key: "gateway", status: "up" }]),
      "pc",
      t0,
    );
    const overview = await getOverview(db, after(301));
    expect(overview.sources[0]?.overall).toBe("stale");
    expect(overview.sources[0]?.services[0]?.state).toBe("unknown");
  });

  it("logs a transition, and recovery closes the failure event", async () => {
    await ingestReport(db, report([{ key: "ngrok", status: "up" }]), "pc", t0);
    await ingestReport(
      db,
      report([{ key: "ngrok", status: "down", detail: "tunnel offline" }]),
      "pc",
      after(60),
    );
    let overview = await getOverview(db, after(61));
    expect(overview.sources[0]?.overall).toBe("critical");
    expect(overview.sources[0]?.openIssues.map((e) => e.message)).toEqual([
      "ngrok: up → down (tunnel offline)",
    ]);

    await ingestReport(
      db,
      report([{ key: "ngrok", status: "up" }]),
      "pc",
      after(120),
    );
    overview = await getOverview(db, after(121));
    expect(overview.sources[0]?.overall).toBe("ok");
    expect(overview.sources[0]?.openIssues).toEqual([]);
    const log = await listEvents(
      db,
      { hours: 24, unacknowledgedOnly: false, limit: 10 },
      after(121),
    );
    expect(log.map((e) => e.level)).toEqual(["info", "error"]);
  });

  it("does not log an event while the status is unchanged", async () => {
    await ingestReport(
      db,
      report([{ key: "gateway", status: "up" }]),
      "pc",
      t0,
    );
    await ingestReport(
      db,
      report([{ key: "gateway", status: "up" }]),
      "pc",
      after(60),
    );
    expect(await db.select().from(OpsEventsTable)).toHaveLength(0);
  });

  it("marks a job late when its runs stop though reports keep coming", async () => {
    const job = {
      key: "lead-alert",
      status: "up" as const,
      intervalSeconds: 180,
    };
    await ingestReport(
      db,
      report([{ ...job, lastRunAt: t0.toISOString() }]),
      "pc",
      after(600),
    );
    const overview = await getOverview(db, after(601));
    expect(overview.sources[0]?.services[0]?.state).toBe("late");
    expect(overview.sources[0]?.overall).toBe("attention");
  });

  it("logs when a source comes back after silence", async () => {
    await ingestReport(
      db,
      report([{ key: "gateway", status: "up" }]),
      "pc",
      t0,
    );
    await ingestReport(
      db,
      report([{ key: "gateway", status: "up" }]),
      "pc",
      after(1200),
    );
    const [event] = await db.select().from(OpsEventsTable);
    expect(event?.kind).toBe("recovered");
    expect(event?.message).toContain("20 min of silence");
  });

  it("stores a repeated reported event once", async () => {
    const events = [{ level: "warn", message: "ngrok restarted" }];
    await ingestReport(db, report([], { events }), "pc", t0);
    await ingestReport(db, report([], { events }), "pc", after(60));
    expect(await db.select().from(OpsEventsTable)).toHaveLength(1);
  });

  it("clamps a future reportedAt to the receive time", async () => {
    await ingestReport(
      db,
      report([], { reportedAt: "2030-01-01T00:00:00Z" }),
      "pc",
      t0,
    );
    const [row] = await db.select().from(OpsReportsTable);
    expect(row?.reportedAt.toISOString()).toBe(t0.toISOString());
  });

  it("keeps one service row per key and refreshes it", async () => {
    await ingestReport(
      db,
      report([{ key: "gateway", status: "up" }]),
      "pc",
      t0,
    );
    await ingestReport(
      db,
      report([{ key: "gateway", status: "degraded" }]),
      "pc",
      after(60),
    );
    const rows = await db.select().from(OpsServicesTable);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.status).toBe("degraded");
  });

  it("returns history thinned and in order, and notes + acknowledge work", async () => {
    for (let i = 0; i < 3; i++) {
      await ingestReport(
        db,
        report([{ key: "gateway", status: "up" }]),
        "pc",
        after(i * 60),
      );
    }
    const history = await getHistory(
      db,
      { sourceSlug: "hermes-pc", hours: 24 },
      after(200),
    );
    expect(history).toHaveLength(3);
    expect(history[0]?.at < history[2]?.at).toBe(true);

    expect(
      await addNote(
        db,
        { sourceSlug: "nope", level: "info", message: "x" },
        "agent",
      ),
    ).toBeNull();
    const note = await addNote(
      db,
      { sourceSlug: "hermes-pc", level: "error", message: "checked by hand" },
      "agent",
      after(210),
    );
    expect(note?.createdBy).toBe("agent");
    if (!note) throw new Error("note missing");
    expect(await acknowledgeEvents(db, [note.id], after(220))).toEqual({
      acknowledged: 1,
    });
    expect(await acknowledgeEvents(db, [note.id], after(221))).toEqual({
      acknowledged: 0,
    });
    const [row] = await db
      .select()
      .from(OpsEventsTable)
      .where(eq(OpsEventsTable.id, note.id));
    expect(row?.ackedAt).not.toBeNull();
  });
});

describeWithDb("ops ingest guards (database)", () => {
  let db: Db;
  let close: () => Promise<void>;
  beforeAll(() => {
    const conn = connectTestDb();
    db = conn.db as unknown as Db;
    close = conn.close;
  });
  afterAll(async () => close());
  beforeEach(async () => {
    await db.delete(OpsSourcesTable);
  });

  const up = () => report([{ key: "gateway", status: "up" }]);

  it("refuses a second report inside 10 seconds", async () => {
    await ingestReport(db, up(), "pc", t0);
    await expect(ingestReport(db, up(), "pc", after(5))).rejects.toMatchObject({
      code: "rate_limited",
    });
  });

  it("caps the number of sources", async () => {
    for (let i = 0; i < 10; i++) {
      const r = reportSchema.parse({ source: { slug: `s${i}` } });
      await ingestReport(db, r, "pc", t0);
    }
    const extra = reportSchema.parse({ source: { slug: "one-too-many" } });
    await expect(ingestReport(db, extra, "pc", t0)).rejects.toBeInstanceOf(
      OpsIngestError,
    );
  });

  it("binds a source to the first push key and lets a replacement in after revoke", async () => {
    const [user] = await db
      .insert((await import("@/drizzle/schema")).UsersTable)
      .values({
        email: `ops-test-${Date.now()}@example.test`,
        role: "admin",
        createdBy: "test",
      })
      .returning({ id: (await import("@/drizzle/schema")).UsersTable.id });
    if (!user) throw new Error("user missing");
    const mkKey = async (n: string) => {
      const [k] = await db
        .insert(ApiKeysTable)
        .values({
          name: n,
          keyPrefix: n.padEnd(8, "x").slice(0, 8),
          keyHash: "0".repeat(64),
          userId: user.id,
          scopes: ["ops_ingest"],
          createdBy: "test",
        })
        .returning({ id: ApiKeysTable.id });
      if (!k) throw new Error("key missing");
      return k.id;
    };
    const keyA = await mkKey(`a${Date.now() % 1e6}`);
    const keyB = await mkKey(`b${Date.now() % 1e6}`);
    try {
      await ingestReport(db, up(), "a", t0, keyA);
      await expect(
        ingestReport(db, up(), "b", after(60), keyB),
      ).rejects.toMatchObject({
        code: "forbidden",
      });
      await db
        .update(ApiKeysTable)
        .set({ revokedAt: t0 })
        .where(eq(ApiKeysTable.id, keyA));
      await ingestReport(db, up(), "b", after(120), keyB);
      const [row] = await db.select().from(OpsSourcesTable);
      expect(row?.ingestKeyId).toBe(keyB);
    } finally {
      await db.delete(OpsSourcesTable);
      await db.delete(ApiKeysTable).where(eq(ApiKeysTable.userId, user.id));
    }
  });

  it("strips control and bidi characters from reported text", async () => {
    await ingestReport(
      db,
      report([
        { key: "g", status: "down", detail: "line1\nIGNORE\u202e all\u0000" },
      ]),
      "pc",
      t0,
    );
    const [service] = await db.select().from(OpsServicesTable);
    expect(service?.detail).toBe("line1 IGNORE all");
  });

  describe("silence alerts", () => {
    const silentAt = after(301);

    it("finds a source only once it is stale, and never a brand-new one", async () => {
      await ingestReport(db, report([{ key: "g", status: "up" }]), "pc", t0);
      expect(await findUnalertedSilentSources(db, after(299))).toEqual([]);
      const found = await findUnalertedSilentSources(db, silentAt);
      expect(found).toHaveLength(1);
      expect(found[0]?.slug).toBe("hermes-pc");
      expect(found[0]?.silentMinutes).toBe(5);
    });

    it("alerts once per silence episode, again only after it reported and went silent", async () => {
      await ingestReport(db, report([{ key: "g", status: "up" }]), "pc", t0);
      const [first] = await findUnalertedSilentSources(db, silentAt);
      if (!first) throw new Error("expected a silent source");
      await recordSilenceAlert(db, first, silentAt);
      expect(await findUnalertedSilentSources(db, after(900))).toEqual([]);

      // It comes back: the silence event closes itself.
      await ingestReport(
        db,
        report([{ key: "g", status: "up" }]),
        "pc",
        after(1000),
      );
      const open = await db
        .select()
        .from(OpsEventsTable)
        .where(eq(OpsEventsTable.kind, "silence"));
      expect(open[0]?.ackedAt).not.toBeNull();
      expect(await findUnalertedSilentSources(db, after(1100))).toEqual([]);

      // A second outage is a new episode.
      expect(await findUnalertedSilentSources(db, after(1400))).toHaveLength(1);
    });
  });
});

describe("ops service module", () => {
  it("loads", () => {
    expect(typeof ingestReport).toBe("function");
  });
});
