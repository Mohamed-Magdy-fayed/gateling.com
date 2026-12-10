import "server-only";

import { and, count, desc, eq, gte, inArray, isNull, sql } from "drizzle-orm";

import type { db as database } from "@/drizzle";
import {
  LeadActivitiesTable,
  type LeadActivity,
  type LeadActivityType,
  type LeadPipelineStatus,
  type LeadSocialProfiles,
  LeadsTable,
} from "@/drizzle/schema";
import { SALES_EXPORT_ROW_LIMIT } from "@/features/core/data-table/lib/limits";
import {
  dueTomorrowWindow,
  startOfLocalDay,
  startOfNextLocalDay,
} from "@/features/system/sales/lib/day-window";
import { CONTACT_ACTIVITY_TYPES } from "@/features/system/sales/lib/derived";
import {
  isBlockedOutbound,
  shouldDischargePromises,
} from "@/features/system/sales/lib/pipeline-status";
import { largestFollowers } from "@/features/system/sales/lib/social-profiles";
import {
  computeTodayBuckets,
  DEFAULT_TODAY_RULES_CONFIG,
  type TodayLeadInput,
} from "@/features/system/sales/lib/today-rules";
import { statusEffectForTick } from "@/features/system/sales/lib/yes-status";
import {
  YES_ACTIVITY_TYPE,
  YES_OUTCOME_LIKE,
  type YesAnswers,
  yesAnswersFromActivities,
  yesOutcome,
} from "@/features/system/sales/lib/yeses";

import { SalesError } from "./errors";
import { buildPipelineWhere, pipelineSortExpr } from "./filters";
import { type Executor, recomputeLeadDerived } from "./recompute";
import type {
  BulkSetStatusInput,
  CreateLeadInput,
  ListPipelineInput,
  LogActivityInput,
  PipelineFilterInput,
  SetMapsListingInput,
  SetSocialProfileInput,
  SetYesInput,
  TodayWorkSummary,
  UpdateLeadInput,
} from "./schemas";
import { getSalesSettings } from "./settings";

/**
 * Re-exported so application callers have one import surface. The
 * implementation lives in `./recompute` because the seed CLI needs it from
 * plain Node, where this file's `server-only` guard would throw.
 */
export { recomputeLeadDerived };

/**
 * Every lead and activity operation lives here as a plain typed function over a
 * database handle. Nothing in this file knows about tRPC, React or HTTP — the
 * router is a thin wrapper, and a future MCP server calls exactly these
 * functions rather than reimplementing the rules.
 *
 * Two invariants this module is responsible for:
 *
 *  1. `lead_activities` is append-only. There is no update or delete function
 *     for activities, and there must not be one.
 *  2. The derived columns on `leads` are never written by callers — only by
 *     `recomputeLeadDerived`, always inside the same transaction as the append
 *     that changed them.
 */

export type Db = typeof database;

const prospectScope = eq(LeadsTable.kind, "prospect");

/**
 * Append an activity and, optionally, move the lead's pipeline status — in one
 * transaction, so a logged call can never leave the pipeline out of step with
 * its own history.
 */
export async function logActivity(
  db: Db,
  input: LogActivityInput,
  actorId: string,
): Promise<{ activityId: string }> {
  return db.transaction((tx) => logActivityInTx(tx, input, actorId));
}

/**
 * `logActivity` without a transaction of its own, so bulk actions can log many
 * leads in one. The caller owns the transaction.
 *
 * The lead row is locked first: concurrent logs on one lead serialise, and a
 * customer or unknown id fails before anything is written.
 *
 * Contacting the lead discharges its outstanding promises (you said you would
 * call back and you just did), and so does closing it — a lost lead must not
 * resurface in Overdue. Discharge stamps `nextActionDoneAt` on the earlier
 * rows rather than editing them away.
 */
export async function logActivityInTx(
  tx: Executor,
  input: LogActivityInput & {
    /** Meeting length for a `demo_scheduled` row; null/absent = the 45-minute demo default. */
    durationMinutes?: number | null;
  },
  actorId: string,
): Promise<{ activityId: string }> {
  const [lead] = await tx
    .select({ doNotContact: LeadsTable.doNotContact })
    .from(LeadsTable)
    .where(and(eq(LeadsTable.id, input.leadId), prospectScope))
    .for("update");
  if (!lead) throw new SalesError("SALES_LEAD_NOT_PROSPECT", input.leadId);
  if (isBlockedOutbound(input.type, lead.doNotContact)) {
    throw new SalesError("SALES_DO_NOT_CONTACT", input.leadId);
  }

  const occurredAt = input.occurredAt ?? new Date();

  if (shouldDischargePromises(input.type, input.pipelineStatus)) {
    await tx
      .update(LeadActivitiesTable)
      .set({ nextActionDoneAt: occurredAt })
      .where(
        and(
          eq(LeadActivitiesTable.leadId, input.leadId),
          isNull(LeadActivitiesTable.nextActionDoneAt),
          sql`${LeadActivitiesTable.nextActionAt} is not null`,
        ),
      );
  }

  const [activity] = await tx
    .insert(LeadActivitiesTable)
    .values({
      leadId: input.leadId,
      type: input.type,
      channel: input.channel ?? null,
      occurredAt,
      outcome: input.outcome ?? null,
      notes: input.notes ?? null,
      nextActionAt: input.nextActionAt ?? null,
      durationMinutes: input.durationMinutes ?? null,
      createdBy: actorId,
    })
    .returning({ id: LeadActivitiesTable.id });

  if (input.pipelineStatus) {
    await tx
      .update(LeadsTable)
      .set({ pipelineStatus: input.pipelineStatus, updatedBy: actorId })
      .where(and(eq(LeadsTable.id, input.leadId), prospectScope));
  }

  await recomputeLeadDerived(tx, input.leadId);

  return { activityId: activity.id };
}

/**
 * Park a lead that has gone quiet. Recorded as an activity so the reason
 * survives in the timeline rather than only as a status flip.
 */
export async function parkLead(
  db: Db,
  leadId: string,
  actorId: string,
  reason?: string,
): Promise<void> {
  await db.transaction((tx) => parkLeadInTx(tx, leadId, actorId, reason));
}

/** `parkLead` inside the caller's transaction. */
export async function parkLeadInTx(
  tx: Executor,
  leadId: string,
  actorId: string,
  reason?: string,
): Promise<void> {
  await logActivityInTx(
    tx,
    {
      leadId,
      type: "status_change",
      outcome: reason ?? "Parked after unanswered follow-ups",
      pipelineStatus: "parked",
    },
    actorId,
  );
}

export type SetYesResult = {
  /** The status the lead moved to, or null when the tick changed none. */
  movedTo: LeadPipelineStatus | null;
  /** Set when a demo was booked, so the router can provision its room. */
  demo: { activityId: string; at: Date } | null;
};

/**
 * Tick one of the owner's yeses and apply its status rule
 * (`lib/yes-status.ts`) in the same transaction, so the checklist and the
 * pipeline status never disagree. The status change is a normal activity row
 * (`demo_scheduled`, `demo_done` or `status_change`), like any other log.
 */
export async function setYes(
  db: Db,
  input: SetYesInput,
  actorId: string,
): Promise<SetYesResult> {
  return db.transaction(async (tx) => {
    const [lead] = await tx
      .select({ status: LeadsTable.pipelineStatus })
      .from(LeadsTable)
      .where(and(eq(LeadsTable.id, input.leadId), prospectScope))
      .for("update");
    if (!lead) throw new SalesError("SALES_LEAD_NOT_PROSPECT", input.leadId);

    const effect = statusEffectForTick(input.step, input.answer, lead.status);
    if (effect.kind === "bookDemo" && !input.demoAt) {
      throw new SalesError("SALES_DEMO_TIME_REQUIRED", input.leadId);
    }

    await logActivityInTx(
      tx,
      {
        leadId: input.leadId,
        type: YES_ACTIVITY_TYPE,
        outcome: yesOutcome(input.step, input.answer),
      },
      actorId,
    );

    if (effect.kind === "bookDemo" && input.demoAt) {
      const { activityId } = await logActivityInTx(
        tx,
        {
          leadId: input.leadId,
          type: "demo_scheduled",
          outcome: YES_STATUS_OUTCOME,
          nextActionAt: input.demoAt,
          pipelineStatus: "demo_scheduled",
        },
        actorId,
      );
      return {
        movedTo: "demo_scheduled",
        demo: { activityId, at: input.demoAt },
      };
    }
    if (effect.kind === "advance") {
      await logActivityInTx(
        tx,
        {
          leadId: input.leadId,
          type: effect.to === "demo_done" ? "demo_done" : "status_change",
          outcome: YES_STATUS_OUTCOME,
          pipelineStatus: effect.to,
        },
        actorId,
      );
      return { movedTo: effect.to, demo: null };
    }
    if (effect.kind === "offerLost" && input.closeLead) {
      await logActivityInTx(
        tx,
        {
          leadId: input.leadId,
          type: "status_change",
          outcome: `Said no: ${input.step}`,
          pipelineStatus: "lost",
        },
        actorId,
      );
      return { movedTo: "lost", demo: null };
    }
    return { movedTo: null, demo: null };
  });
}

/** Outcome text on the status row a yes tick writes. */
const YES_STATUS_OUTCOME = "Moved by a yes tick";

export async function createLead(
  db: Db,
  input: CreateLeadInput,
  actorId: string,
): Promise<{ id: string }> {
  const [row] = await db
    .insert(LeadsTable)
    .values({ ...input, kind: "prospect", updatedBy: actorId })
    .returning({ id: LeadsTable.id });
  return row;
}

export async function updateLead(
  db: Db,
  input: UpdateLeadInput,
  actorId: string,
): Promise<void> {
  const { id, ...fields } = input;
  const updated = await db
    .update(LeadsTable)
    .set({ ...fields, updatedBy: actorId })
    .where(and(eq(LeadsTable.id, id), prospectScope))
    .returning({ id: LeadsTable.id });
  // An unknown or non-prospect id must not report success.
  if (updated.length === 0) throw new SalesError("SALES_LEAD_NOT_PROSPECT", id);
}

/**
 * Records research for one platform. Read-modify-write under a row lock, so
 * two agents updating different platforms cannot drop each other's entry, and
 * `socialFollowers` (the new-queue ranking) moves with the profiles.
 */
export async function setSocialProfile(
  db: Db,
  input: SetSocialProfileInput,
  actorId: string,
): Promise<LeadSocialProfiles> {
  return db.transaction(async (tx) => {
    const [lead] = await tx
      .select({
        socialProfiles: LeadsTable.socialProfiles,
        socialFollowers: LeadsTable.socialFollowers,
      })
      .from(LeadsTable)
      .where(and(eq(LeadsTable.id, input.id), prospectScope))
      .for("update");
    if (!lead) throw new SalesError("SALES_LEAD_NOT_PROSPECT", input.id);

    const { [input.platform]: previous, ...others } = lead.socialProfiles;
    const kept = previous?.status === "found" ? previous : null;
    const checkedAt = new Date().toISOString();
    const socialProfiles: LeadSocialProfiles =
      input.status === "clear"
        ? others
        : {
            ...others,
            [input.platform]:
              input.status === "found"
                ? {
                    status: "found",
                    url: input.url,
                    handle: input.handle ?? null,
                    followers: input.followers ?? null,
                    posts: input.posts ?? null,
                    bio: input.bio ?? null,
                    // Omitted (an agent re-researching numbers) keeps the
                    // operator's name and uploaded picture; null clears them.
                    displayName:
                      input.displayName === undefined
                        ? (kept?.displayName ?? null)
                        : input.displayName,
                    avatarUrl:
                      input.avatarUrl === undefined
                        ? (kept?.avatarUrl ?? null)
                        : input.avatarUrl,
                    checkedAt,
                  }
                : { status: "notFound", checkedAt },
          };

    await tx
      .update(LeadsTable)
      .set({
        socialProfiles,
        socialFollowers:
          largestFollowers(socialProfiles) ?? lead.socialFollowers,
        updatedBy: actorId,
      })
      .where(eq(LeadsTable.id, input.id));
    return socialProfiles;
  });
}

/** The fields `leadFieldViolation` compares against; null when not a prospect. */
export async function getLeadGuardFields(
  db: Db,
  id: string,
): Promise<{ doNotContact: boolean; ownerId: string | null } | null> {
  const [row] = await db
    .select({
      doNotContact: LeadsTable.doNotContact,
      ownerId: LeadsTable.ownerId,
    })
    .from(LeadsTable)
    .where(and(eq(LeadsTable.id, id), prospectScope))
    .limit(1);
  return row ?? null;
}

export async function getLead(db: Db, id: string) {
  const [lead] = await db
    .select()
    .from(LeadsTable)
    .where(and(eq(LeadsTable.id, id), prospectScope))
    .limit(1);

  if (!lead) return null;

  const activities: LeadActivity[] = await db
    .select()
    .from(LeadActivitiesTable)
    .where(eq(LeadActivitiesTable.leadId, id))
    // Reverse chronological: most recent first.
    .orderBy(
      desc(LeadActivitiesTable.occurredAt),
      desc(LeadActivitiesTable.createdAt),
    );

  return { lead, activities };
}

/**
 * The lead's Google Maps listing. Only the fields sent change. Typed Maps
 * numbers are dated, like researched social numbers.
 */
export async function setMapsListing(
  db: Db,
  input: SetMapsListingInput,
  actorId: string,
): Promise<void> {
  const { id, rating, reviewCount, category, address } = input;
  const numbersTouched =
    rating !== undefined || reviewCount !== undefined || category !== undefined;

  const updated = await db
    .update(LeadsTable)
    .set({
      ...(address !== undefined ? { address } : {}),
      ...(rating !== undefined ? { mapsRating: rating } : {}),
      ...(reviewCount !== undefined ? { mapsReviewCount: reviewCount } : {}),
      ...(category !== undefined ? { mapsCategory: category } : {}),
      ...(numbersTouched ? { mapsCheckedAt: new Date() } : {}),
      updatedBy: actorId,
    })
    .where(and(eq(LeadsTable.id, id), prospectScope))
    .returning({ id: LeadsTable.id });
  if (updated.length === 0) throw new SalesError("SALES_LEAD_NOT_PROSPECT", id);
}

/**
 * The columns the pipeline grid shows and exports. Inbound-only fields
 * (email, message, UTM, IP) never leave the server for a prospect row.
 */
const pipelineGridSelect = {
  id: LeadsTable.id,
  name: LeadsTable.name,
  nameAr: LeadsTable.nameAr,
  city: LeadsTable.city,
  area: LeadsTable.area,
  phone: LeadsTable.phone,
  phoneSecondary: LeadsTable.phoneSecondary,
  whatsappStatus: LeadsTable.whatsappStatus,
  whatsappProfileName: LeadsTable.whatsappProfileName,
  tier: LeadsTable.tier,
  businessType: LeadsTable.businessType,
  socialFollowers: LeadsTable.socialFollowers,
  pipelineStatus: LeadsTable.pipelineStatus,
  doNotContact: LeadsTable.doNotContact,
  followUpCount: LeadsTable.followUpCount,
  lastContactedAt: LeadsTable.lastContactedAt,
  nextActionAt: LeadsTable.nextActionAt,
  createdAt: LeadsTable.createdAt,
};

export async function listPipeline(db: Db, input: ListPipelineInput) {
  const where = buildPipelineWhere(input);

  const [{ total }] = await db
    .select({ total: count() })
    .from(LeadsTable)
    .where(where);

  const pageCount = Math.max(1, Math.ceil(Number(total) / input.perPage));
  const page = Math.min(input.page, pageCount);

  const rows = await db
    .select(pipelineGridSelect)
    .from(LeadsTable)
    .where(where)
    .orderBy(...pipelineSortExpr(input.sorting))
    .limit(input.perPage)
    .offset((page - 1) * input.perPage);

  const yeses = await yesAnswersByLead(
    db,
    rows.map((row) => row.id),
  );
  return {
    rows: rows.map((row) => ({
      ...row,
      yesAnswers: yeses.get(row.id) ?? {},
    })),
    pageCount,
    total: Number(total),
  };
}

/** A tick on the yes checklist (`lib/yeses.ts`): bookkeeping, not contact. */
export const isYesTick = sql`(${LeadActivitiesTable.type} = ${YES_ACTIVITY_TYPE} and coalesce(${LeadActivitiesTable.outcome}, '') like ${YES_OUTCOME_LIKE})`;

/**
 * Each lead's current yes answers, from its ticks. `leadIds` limits it to one
 * page; null loads every prospect (Today).
 */
async function yesAnswersByLead(
  db: Db,
  leadIds: readonly string[] | null,
): Promise<Map<string, YesAnswers>> {
  if (leadIds?.length === 0) return new Map();
  const ticks = await db
    .select({
      leadId: LeadActivitiesTable.leadId,
      type: LeadActivitiesTable.type,
      outcome: LeadActivitiesTable.outcome,
      createdAt: LeadActivitiesTable.createdAt,
    })
    .from(LeadActivitiesTable)
    .where(
      and(
        isYesTick,
        leadIds ? inArray(LeadActivitiesTable.leadId, [...leadIds]) : undefined,
      ),
    );

  const byLead = new Map<string, typeof ticks>();
  for (const row of ticks) {
    byLead.set(row.leadId, [...(byLead.get(row.leadId) ?? []), row]);
  }
  return new Map(
    [...byLead].map(([leadId, rows]) => [
      leadId,
      yesAnswersFromActivities(rows),
    ]),
  );
}

/**
 * Every row matching the grid's filters, up to `limit`. Fetches one extra row
 * so the caller can tell a complete export from a truncated one.
 */
export async function exportPipeline(
  db: Db,
  input: PipelineFilterInput,
  limit: number = SALES_EXPORT_ROW_LIMIT,
) {
  const rows = await db
    .select(pipelineGridSelect)
    .from(LeadsTable)
    .where(buildPipelineWhere(input))
    .orderBy(...pipelineSortExpr(input.sorting))
    .limit(limit + 1);

  const truncated = rows.length > limit;
  const kept = truncated ? rows.slice(0, limit) : rows;
  const yeses = await yesAnswersByLead(
    db,
    kept.map((row) => row.id),
  );
  return {
    rows: kept.map((row) => ({ ...row, yesAnswers: yeses.get(row.id) ?? {} })),
    truncated,
    limit,
  };
}

const BULK_PARK_REASON = "Parked from the pipeline (bulk)";
const BULK_LOST_REASON = "Marked lost from the pipeline (bulk)";

/**
 * Close many leads at once. Each lead gets its own `status_change` activity
 * (parks go through `parkLeadInTx`), all in one transaction: an unknown or
 * non-prospect id rolls the whole batch back, so the result is all or nothing.
 */
export async function bulkSetStatus(
  db: Db,
  input: BulkSetStatusInput,
  actorId: string,
): Promise<{ updated: number }> {
  const ids = [...new Set(input.ids)];
  await db.transaction(async (tx) => {
    // Bounds how long a slow batch can hold its row locks.
    await tx.execute(sql`set local statement_timeout = '10s'`);
    for (const leadId of ids) {
      if (input.status === "parked") {
        await parkLeadInTx(tx, leadId, actorId, BULK_PARK_REASON);
      } else {
        await logActivityInTx(
          tx,
          {
            leadId,
            type: "status_change",
            outcome: BULK_LOST_REASON,
            pipelineStatus: "lost",
          },
          actorId,
        );
      }
    }
  });
  return { updated: ids.length };
}

/**
 * Load the pipeline and bucket it. The rule evaluation itself is delegated to
 * `computeTodayBuckets` so it stays pure and testable — this function's only
 * job is to assemble its input.
 */
export async function getTodayWork(
  db: Db,
  options: { now?: Date; newQueueCap?: number } = {},
): Promise<TodayWorkSummary> {
  const now = options.now ?? new Date();
  const settings = await getSalesSettings(db);
  const newQueueCap = options.newQueueCap ?? settings.newQueueCap;

  const [leads, stats, yeses] = await Promise.all([
    todayLeadInputs(db),
    todayStats(db, now, settings.timeZone),
    yesAnswersByLead(db, null),
  ]);

  return {
    ...computeTodayBuckets(
      leads.map((lead) => ({
        ...lead,
        yesAnswers: yeses.get(lead.id) ?? {},
      })),
      now,
      { ...DEFAULT_TODAY_RULES_CONFIG, newQueueCap },
      startOfLocalDay(now, settings.timeZone),
      startOfNextLocalDay(now, settings.timeZone),
    ),
    ...stats,
    timeZone: settings.timeZone,
    newQueueCap,
    now,
  };
}

/** Conversations for the progress chip: a two-way exchange or a demo step. */
const CONVERSATION_TODAY_TYPES = [
  "call",
  "whatsapp_reply",
  "demo_agreed",
  "demo_scheduled",
] as const satisfies readonly LeadActivityType[];

/**
 * Today's counts for the progress header, in one statement. Day boundaries
 * are business-local (Cairo), not UTC.
 */
async function todayStats(db: Db, now: Date, timeZone: string) {
  const dayStart = startOfLocalDay(now, timeZone).toISOString();
  const dayEnd = startOfNextLocalDay(now, timeZone).toISOString();
  const tomorrow = dueTomorrowWindow(now, timeZone);
  const A = LeadActivitiesTable;

  const [row] = await db
    .select({
      // Closing a lead (park, bulk park/lost) is bookkeeping, not work: it
      // drops the lead from today's total instead. Counting it let one bulk
      // park of 240 leads read as "240 done". Yes ticks are bookkeeping too.
      doneToday:
        sql<number>`count(distinct ${A.leadId}) filter (where ${A.type} <> 'status_change' and not ${isYesTick})`.mapWith(
          Number,
        ),
      conversationsToday:
        sql<number>`count(distinct ${A.leadId}) filter (where ${inArray(A.type, CONVERSATION_TODAY_TYPES)})`.mapWith(
          Number,
        ),
      demosBookedToday:
        sql<number>`count(distinct ${A.leadId}) filter (where ${A.type} = 'demo_scheduled')`.mapWith(
          Number,
        ),
      // First contact ever falls today — a lead first reached yesterday and
      // again today is not a new lead.
      newTouchedToday: sql<number>`(
        select count(*) from (
          select ${A.leadId}, min(${A.occurredAt}) as first_contact
          from ${A}
          inner join ${LeadsTable} on ${LeadsTable.id} = ${A.leadId} and ${prospectScope}
          where ${inArray(A.type, CONTACT_ACTIVITY_TYPES)}
          group by ${A.leadId}
        ) first_contacts
        where first_contact >= ${dayStart}::timestamptz and first_contact < ${dayEnd}::timestamptz
      )`.mapWith(Number),
      dueTomorrow: sql<number>`(
        select count(*) from ${LeadsTable}
        where ${prospectScope}
          and ${LeadsTable.nextActionAt} >= ${tomorrow.start.toISOString()}::timestamptz
          and ${LeadsTable.nextActionAt} < ${tomorrow.end.toISOString()}::timestamptz
      )`.mapWith(Number),
      hasProspects: sql<boolean>`exists (select 1 from ${LeadsTable} where ${prospectScope})`,
    })
    .from(A)
    .innerJoin(LeadsTable, and(eq(LeadsTable.id, A.leadId), prospectScope))
    .where(
      and(
        sql`${A.occurredAt} >= ${dayStart}::timestamptz`,
        sql`${A.occurredAt} < ${dayEnd}::timestamptz`,
        // Notes count: any log takes a lead off today's list, so it counts
        // as done (`computeTodayBuckets`, `lastWorkedAt`).
      ),
    );

  return {
    doneToday: row?.doneToday ?? 0,
    conversationsToday: row?.conversationsToday ?? 0,
    demosBookedToday: row?.demosBookedToday ?? 0,
    newTouchedToday: row?.newTouchedToday ?? 0,
    dueTomorrow: row?.dueTomorrow ?? 0,
    hasProspects: Boolean(row?.hasProspects),
  };
}

/**
 * Fully qualified references for the per-lead subqueries below. In a
 * single-table select Drizzle renders `${Table.column}` without its table
 * name, so `${LeadActivitiesTable.leadId} = ${LeadsTable.id}` became
 * `"leadId" = "id"` — both resolving to `lead_activities` — and every
 * subquery silently matched nothing.
 */
const leadIdRef = sql`${LeadsTable}.${sql.identifier(LeadsTable.id.name)}`;
function act(column: keyof typeof LeadActivitiesTable.$inferSelect) {
  return sql`act.${sql.identifier(LeadActivitiesTable[column].name)}`;
}

/** Every prospect as the rules module's input. */
async function todayLeadInputs(db: Db): Promise<TodayLeadInput[]> {
  // Per-lead facts the cache columns cannot express. Computed as subqueries
  // so this stays a single round trip rather than N+1.
  const rows = await db
    .select({
      id: LeadsTable.id,
      name: LeadsTable.name,
      nameAr: LeadsTable.nameAr,
      city: LeadsTable.city,
      area: LeadsTable.area,
      phone: LeadsTable.phone,
      phoneSecondary: LeadsTable.phoneSecondary,
      whatsappStatus: LeadsTable.whatsappStatus,
      whatsappProfileName: LeadsTable.whatsappProfileName,
      tier: LeadsTable.tier,
      socialFollowers: LeadsTable.socialFollowers,
      socialPlatform: LeadsTable.socialPlatform,
      socialHandle: LeadsTable.socialHandle,
      address: LeadsTable.address,
      socialProfiles: LeadsTable.socialProfiles,
      pipelineStatus: LeadsTable.pipelineStatus,
      doNotContact: LeadsTable.doNotContact,
      notes: LeadsTable.notes,
      lastContactedAt: LeadsTable.lastContactedAt,
      followUpCount: LeadsTable.followUpCount,
      nextActionAt: LeadsTable.nextActionAt,
      hasDemoScheduledActivity: sql<boolean>`exists (
        select 1 from ${LeadActivitiesTable} act
        where ${act("leadId")} = ${leadIdRef} and ${act("type")} = 'demo_scheduled'
      )`,
      hasInboundReply: sql<boolean>`exists (
        select 1 from ${LeadActivitiesTable} act
        where ${act("leadId")} = ${leadIdRef} and ${act("type")} = 'whatsapp_reply'
      )`,
      // Anything logged, notes included: a lead worked today is done for today.
      // Yes ticks are not work (`lib/yeses.ts`), so they don't count.
      // Raw-subquery timestamps come back as epoch milliseconds so nothing
      // depends on how the driver renders a bare `max(timestamptz)`.
      lastWorkedAtMs: sql<number | null>`(
        select extract(epoch from max(${act("createdAt")})) * 1000
        from ${LeadActivitiesTable} act
        where ${act("leadId")} = ${leadIdRef}
          and not (${act("type")} = ${YES_ACTIVITY_TYPE} and coalesce(${act("outcome")}, '') like ${YES_OUTCOME_LIKE})
      )`.mapWith(Number),
      // Funnel facts (`lib/funnel.ts`): the VIDEO outcome convention and the
      // latest demo, which the trial is counted from.
      hasVideoSent: sql<boolean>`exists (
        select 1 from ${LeadActivitiesTable} act
        where ${act("leadId")} = ${leadIdRef}
          and ${act("type")} = 'whatsapp_sent'
          and upper(btrim(${act("outcome")})) like 'VIDEO%'
      )`,
      lastDemoDoneAtMs: sql<number | null>`(
        select extract(epoch from max(${act("occurredAt")})) * 1000
        from ${LeadActivitiesTable} act
        where ${act("leadId")} = ${leadIdRef} and ${act("type")} = 'demo_done'
      )`.mapWith(Number),
    })
    .from(LeadsTable)
    .where(prospectScope);

  return rows.map(({ lastWorkedAtMs, lastDemoDoneAtMs, ...row }) => ({
    ...row,
    hasDemoScheduledActivity: Boolean(row.hasDemoScheduledActivity),
    hasInboundReply: Boolean(row.hasInboundReply),
    hasVideoSent: Boolean(row.hasVideoSent),
    lastWorkedAt: msToDate(lastWorkedAtMs),
    lastDemoDoneAt: msToDate(lastDemoDoneAtMs),
  }));
}

/** `mapWith(Number)` turns SQL null into 0 for some drivers; treat both as none. */
function msToDate(ms: number | null): Date | null {
  return ms ? new Date(ms) : null;
}

export type PipelineCounters = {
  byStatus: Record<LeadPipelineStatus, number>;
  total: number;
  contactedThisWeek: number;
  demosBooked: number;
};

/** The simple counter strip: totals by status, this week's contacts, demos. */
export async function getPipelineCounters(
  db: Db,
  now: Date = new Date(),
): Promise<PipelineCounters> {
  const weekAgo = new Date(now.getTime() - 7 * 86_400_000);

  const [statusRows, contactedRow] = await Promise.all([
    db
      .select({
        pipelineStatus: LeadsTable.pipelineStatus,
        count: count(),
      })
      .from(LeadsTable)
      .where(prospectScope)
      .groupBy(LeadsTable.pipelineStatus),

    db
      .select({ count: count() })
      .from(LeadsTable)
      .where(
        // `gte`, not a raw `sql` fragment: postgres-js cannot bind a bare Date
        // there, while the column's own mapper serialises it.
        and(prospectScope, gte(LeadsTable.lastContactedAt, weekAgo)),
      ),
  ]);

  const byStatus = {} as Record<LeadPipelineStatus, number>;
  let total = 0;
  for (const row of statusRows) {
    byStatus[row.pipelineStatus] = row.count;
    total += row.count;
  }

  // "Booked" means a demo is actually on the calendar or already happened —
  // `demo_agreed` alone is a promise, which is what the Rescue bucket chases.
  const demosBooked =
    (byStatus.demo_scheduled ?? 0) +
    (byStatus.demo_done ?? 0) +
    (byStatus.won ?? 0);

  return {
    byStatus,
    total,
    contactedThisWeek: contactedRow[0]?.count ?? 0,
    demosBooked,
  };
}
