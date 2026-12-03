import {
  integer,
  pgTable,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

import { createdAt, id } from "@/drizzle/schemas/helpers";
import { ApiKeysTable } from "@/drizzle/schemas/system/api-keys-table";

/**
 * One machine (or system) that reports its status to gateling.com, for example
 * the owner's Windows PC running Hermes. Created on its first report, so
 * adding a second source needs no code change. See docs/ops-mcp.md.
 */
export const OpsSourcesTable = pgTable(
  "ops_sources",
  {
    id,
    slug: varchar({ length: 64 }).notNull(),
    name: varchar({ length: 120 }).notNull(),
    /** No report for this long and the whole source counts as stale. */
    staleAfterSeconds: integer().notNull().default(300),
    /** Receive time of the newest report; null until the first one. */
    lastReportAt: timestamp({ withTimezone: true }),
    /**
     * The push key that claimed this source on its first report. Another key
     * cannot report as it (unless this one was revoked), so a leaked key for
     * one machine cannot keep a dead machine looking alive.
     */
    ingestKeyId: uuid().references(() => ApiKeysTable.id, {
      onDelete: "set null",
    }),
    createdAt,
  },
  (table) => [uniqueIndex("ops_sources_slug_idx").on(table.slug)],
);

export type OpsSource = typeof OpsSourcesTable.$inferSelect;
