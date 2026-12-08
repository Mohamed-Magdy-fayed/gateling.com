import { index, jsonb, pgTable, timestamp, uuid } from "drizzle-orm/pg-core";

import { id } from "@/drizzle/schemas/helpers";
import { OpsSourcesTable } from "./ops-sources-table";

export type OpsTemplateStatus = { name: string; status: string };

/**
 * One row per accepted report: the business numbers (`metrics`, for example
 * chatsToday or alertsFailed) and message-template statuses at that moment.
 * Kept for 14 days so an agent can read a trend; the newest row per source
 * is what the dashboard shows.
 */
export const OpsReportsTable = pgTable(
  "ops_reports",
  {
    id,
    sourceId: uuid()
      .notNull()
      .references(() => OpsSourcesTable.id, { onDelete: "cascade" }),
    /** The reporter's own clock, clamped to the receive time. */
    reportedAt: timestamp({ withTimezone: true }).notNull(),
    receivedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    metrics: jsonb().$type<Record<string, number>>().notNull().default({}),
    templates: jsonb().$type<OpsTemplateStatus[]>().notNull().default([]),
  },
  (table) => [
    index("ops_reports_source_received_idx").on(
      table.sourceId,
      table.receivedAt,
    ),
  ],
);

export type OpsReport = typeof OpsReportsTable.$inferSelect;
