import { TRPCError } from "@trpc/server";
import { z } from "zod";

import { opsEventLevelValues } from "@/drizzle/schema";
import { assertAdminRole } from "@/features/system/shared/staff-access";
import { createTRPCRouter, protectedProcedure } from "@/integrations/trpc/init";

import { reportSchema } from "../lib/report-schema";
import * as service from "./service";

/**
 * Operations data is the owner's: server health, template status and what the
 * PC is doing. Admin only, checked in the procedure because the dashboard
 * route guard is not the authorisation.
 */
const adminProcedure = protectedProcedure.use(({ ctx, next }) => {
  assertAdminRole(ctx.session.user.role);
  return next();
});

const sourceSlug = z.string().min(1).max(64);

export const opsRouter = createTRPCRouter({
  overview: adminProcedure.query(({ ctx }) => service.getOverview(ctx.db)),

  events: adminProcedure
    .input(
      z.object({
        sourceSlug: sourceSlug.optional(),
        level: z.enum(opsEventLevelValues).optional(),
        hours: z
          .number()
          .int()
          .min(1)
          .max(24 * 90)
          .default(24),
        unacknowledgedOnly: z.boolean().default(false),
        limit: z.number().int().min(1).max(200).default(50),
      }),
    )
    .query(({ ctx, input }) => service.listEvents(ctx.db, input)),

  history: adminProcedure
    .input(
      z.object({
        sourceSlug,
        hours: z
          .number()
          .int()
          .min(1)
          .max(24 * 14)
          .default(24),
      }),
    )
    .query(({ ctx, input }) => service.getHistory(ctx.db, input)),

  /** Same ingest as POST /api/ops/report, for an agent or the owner. */
  report: adminProcedure
    .input(reportSchema)
    .mutation(({ ctx, input }) =>
      service.ingestReport(ctx.db, input, actorLabel(ctx.session)),
    ),

  addNote: adminProcedure
    .input(
      z.object({
        sourceSlug,
        level: z.enum(opsEventLevelValues).default("info"),
        message: z.string().trim().min(1).max(500),
        serviceKey: z.string().max(64).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const event = await service.addNote(
        ctx.db,
        input,
        actorLabel(ctx.session),
      );
      if (!event) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: `No source "${input.sourceSlug}". Sources are created by their first report.`,
        });
      }
      return event;
    }),

  acknowledge: adminProcedure
    .input(z.object({ eventIds: z.array(z.uuid()).min(1).max(100) }))
    .mutation(({ ctx, input }) =>
      service.acknowledgeEvents(ctx.db, input.eventIds),
    ),
});

/** Who to record: the key for an agent, the email for a person. */
function actorLabel(session: {
  sessionId: string;
  user: { email?: string | null };
}): string {
  if (session.sessionId.startsWith("api-key:")) return "mcp-agent";
  return session.user.email ?? "admin";
}
