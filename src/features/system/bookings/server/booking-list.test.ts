import { drizzle } from "drizzle-orm/postgres-js";
import { describe, expect, test } from "vitest";

import * as schema from "@/drizzle/schema";

import { AGENT_ACTOR_ID, AGENT_BOOKED_OUTCOME } from "../lib/agent-booking";
import { bookingListQueries } from "./booking-list";

/**
 * The union is checked as SQL (a mock drizzle, no database): both sources are
 * read, the agent side is limited to the agent's demo activities, and every
 * filter applies to the combined rows. The query was also run against the
 * local database by hand (see plan.md, increment 4).
 */
const db = drizzle.mock({ schema });
const base = { page: 1, perPage: 20, sorting: [] };

function render(input: Parameters<typeof bookingListQueries>[1]) {
  const queries = bookingListQueries(db as never, input);
  return { count: queries.count().toSQL(), page: queries.page(2).toSQL() };
}

describe("bookingListQueries", () => {
  test("unions website bookings with the agent's demo activities", () => {
    const { page } = render(base);
    expect(page.sql).toContain('with "all_bookings" as');
    expect(page.sql).toContain("union all");
    expect(page.sql).toContain('from "bookings"');
    expect(page.sql).toContain('from "lead_activities"');
    expect(page.sql).toContain('"lead_activities"."createdBy" = $');
    expect(page.params).toContain("demo_scheduled");
    expect(page.params).toContain(AGENT_ACTOR_ID);
    expect(page.params).toContain(AGENT_BOOKED_OUTCOME.whatsapp);
    // Paged over the union, newest first by default.
    expect(page.sql).toMatch(/order by "startsAt" desc/);
    expect(page.params).toContain(20);
  });

  test("status, date range and search apply to both sources", () => {
    const { count, page } = render({
      ...base,
      status: "confirmed",
      from: "2026-12-01T00:00:00Z",
      to: "2026-12-31T00:00:00Z",
      globalFilter: " 2218 ",
    });
    for (const query of [count, page]) {
      expect(query.sql).toContain('from "all_bookings" where');
      expect(query.sql).toContain('"startsAt" >=');
      expect(query.sql).toContain('"startsAt" <=');
      expect(query.sql).toContain('"phone" ilike');
      expect(query.params).toContain("confirmed");
      expect(query.params).toContain("%2218%");
    }
  });

  test("ascending start order is honoured", () => {
    const { page } = render({
      ...base,
      sorting: [{ id: "startsAt", desc: false }],
    });
    expect(page.sql).toMatch(/order by "startsAt" asc/);
  });

  test("the date range is passed as ISO text cast to timestamptz, never a Date", () => {
    const { count, page } = render({
      ...base,
      from: "2026-12-01T00:00:00+02:00",
      to: "2026-12-31",
    });
    for (const query of [count, page]) {
      expect(query.sql).toMatch(/"startsAt" >= \$\d+::timestamptz/);
      expect(query.sql).toMatch(/"startsAt" <= \$\d+::timestamptz/);
      expect(query.params).toContain("2026-11-30T22:00:00.000Z");
      expect(query.params).toContain("2026-12-31T00:00:00.000Z");
      expect(query.params.some((param) => param instanceof Date)).toBe(false);
    }
  });

  test("an invalid date is ignored rather than sent to the database", () => {
    const { page } = render({ ...base, from: "not-a-date" });
    expect(page.sql).not.toContain('"startsAt" >=');
  });

  test("status sorts by the enum's declared order, not alphabetically", () => {
    const { page } = render({
      ...base,
      sorting: [{ id: "status", desc: false }],
    });
    expect(page.sql).toMatch(
      /order by array_position\(array\[\$\d+, \$\d+, \$\d+, \$\d+, \$\d+\]::text\[\], "status"\) asc, "startsAt" desc/,
    );
    const ranks = page.params.filter((param) =>
      ["requested", "confirmed", "cancelled", "completed", "no_show"].includes(
        param as string,
      ),
    );
    expect(ranks.slice(-5)).toEqual([
      "requested",
      "confirmed",
      "cancelled",
      "completed",
      "no_show",
    ]);
    const desc = render({ ...base, sorting: [{ id: "status", desc: true }] });
    expect(desc.page.sql).toMatch(/"status"\) desc/);
  });
});
