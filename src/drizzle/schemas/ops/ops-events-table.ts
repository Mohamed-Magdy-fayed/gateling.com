import {
  index,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

import { id } from "@/drizzle/schemas/helpers";
import { OpsSourcesTable } from "./ops-sources-table";

export const opsEventLevelValues = ["info", "warn", "error"] as const;
export type OpsEventLevel = (typeof opsEventLevelValues)[number];
export const opsEventLevelEnum = pgEnum("ops_event_level", opsEventLevelValues);

/**
 * The incident log: a service changing state, a source coming back after
 * silence, something the reporter flagged, or a note an agent or the owner
 * added. Errors and warnings stay on the dashboard until acknowledged.
 */
export const OpsEventsTable = pgTable(
  "ops_events",
  {
    id,
    sourceId: uuid()
      .notNull()
      .references(() => OpsSourcesTable.id, { onDelete: "cascade" }),
    serviceKey: varchar({ length: 64 }),
    level: opsEventLevelEnum().notNull(),
    /** transition | reported | recovered | silence | note */
    kind: varchar({ length: 32 }).notNull(),
    message: text().notNull(),
    at: timestamp({ withTimezone: true }).notNull().defaultNow(),
    /** The API key's name, or "system" for events the server derived. */
    createdBy: varchar({ length: 100 }).notNull(),
    ackedAt: timestamp({ withTimezone: true }),
  },
  (table) => [
    index("ops_events_source_at_idx").on(table.sourceId, table.at),
    index("ops_events_level_acked_idx").on(table.level, table.ackedAt),
  ],
);

export type OpsEvent = typeof OpsEventsTable.$inferSelect;
