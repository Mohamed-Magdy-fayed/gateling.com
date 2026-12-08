import {
  boolean,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

import { id } from "@/drizzle/schemas/helpers";
import { OpsSourcesTable } from "./ops-sources-table";

export const opsServiceStatusValues = ["up", "degraded", "down"] as const;
export type OpsServiceStatus = (typeof opsServiceStatusValues)[number];
export const opsServiceStatusEnum = pgEnum(
  "ops_service_status",
  opsServiceStatusValues,
);

/**
 * The latest known state of one service on a source (gateway, tunnel, a
 * scheduled job). One row per (source, key), overwritten on every report;
 * history lives in `ops_events` (status changes) and `ops_reports`.
 */
export const OpsServicesTable = pgTable(
  "ops_services",
  {
    id,
    sourceId: uuid()
      .notNull()
      .references(() => OpsSourcesTable.id, { onDelete: "cascade" }),
    key: varchar({ length: 64 }).notNull(),
    name: varchar({ length: 120 }).notNull(),
    /** Free label: gateway, tunnel, job, monitor … */
    kind: varchar({ length: 32 }).notNull().default("service"),
    status: opsServiceStatusEnum().notNull(),
    /** Short human reason, e.g. "HTTP 502" or "3 alerts sent". */
    detail: text(),
    /** For jobs: when it last ran, and whether that run succeeded. */
    lastRunAt: timestamp({ withTimezone: true }),
    lastRunOk: boolean(),
    /** For jobs: how often it should run. A run overdue by 2× is "late". */
    intervalSeconds: integer(),
    statusChangedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    meta: jsonb().$type<Record<string, string | number | boolean | null>>(),
  },
  (table) => [
    uniqueIndex("ops_services_source_key_idx").on(table.sourceId, table.key),
  ],
);

export type OpsService = typeof OpsServicesTable.$inferSelect;
