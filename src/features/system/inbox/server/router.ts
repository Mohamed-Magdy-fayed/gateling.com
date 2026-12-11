import { TRPCError } from "@trpc/server";
import { and, asc, count, desc, eq, gt, ilike, or } from "drizzle-orm";
import { headers } from "next/headers";
import { z } from "zod";

import {
  InboxConversationsTable,
  InboxMessagesTable,
  LeadsTable,
} from "@/drizzle/schema";
import {
  botGuardFieldsSchema,
  clientIpFrom,
  splitBotGuardFields,
} from "@/features/core/bot-guard/lib/rules";
import { requireHumanSubmission } from "@/features/core/bot-guard/server/trpc";
import { routeCustomerMessage } from "@/features/system/agent/server/intake";
import { intakeDeps } from "@/features/system/agent/server/intake-deps";
import { isSendBurstExceeded } from "@/features/system/agent/server/send-burst";
import {
  issueVisitorId,
  readVisitorId,
} from "@/features/system/agent/server/visitor";
import { assertAdminRole } from "@/features/system/shared/staff-access";
import { inboxOutboundRequestedEvent } from "@/integrations/inngest/client";
import { sendEventSafely } from "@/integrations/inngest/send";
import {
  baseProcedure,
  createTRPCRouter,
  protectedProcedure,
} from "@/integrations/trpc/init";
import { previewOf, recordWebCustomerMessage } from "./service";

/** WhatsApp only allows free-form replies this long after the customer last wrote. */
export const WHATSAPP_REPLY_WINDOW_MS = 24 * 60 * 60 * 1000;
const LIST_LIMIT = 100;
const MESSAGE_LIMIT = 300;
const MAX_BODY_LENGTH = 4000;
/** Per-visitor cap on widget messages, so the AI cannot be spammed through the site. */
const WEB_RATE_LIMIT = 8;
const WEB_RATE_WINDOW_MS = 60_000;

/** Earlier messages the junk filter compares a new message against. */
const RECENT_LIMIT = 50;

const bodySchema = z.string().trim().min(1).max(MAX_BODY_LENGTH);
const sendInputSchema = z.object({
  body: bodySchema,
  ...botGuardFieldsSchema.shape,
});

/** The signed-in user of a session that has not expired, else null (anonymous). */
function activeUser<U>(
  session: { exp: number; user: U } | null | undefined,
): U | null {
  return session && session.exp * 1000 > Date.now() ? session.user : null;
}

/** A signed-in user's web thread, or an anonymous visitor's. */
function webThreadFilter(userId: string | null, visitorId: string | null) {
  return and(
    eq(InboxConversationsTable.channel, "web"),
    userId
      ? eq(InboxConversationsTable.userId, userId)
      : eq(InboxConversationsTable.visitorId, visitorId ?? ""),
  );
}

export const inboxRouter = createTRPCRouter({
  list: protectedProcedure
    .input(
      z.object({
        search: z.string().trim().max(100).optional(),
        owner: z.enum(["ai", "human", "all"]).default("all"),
      }),
    )
    .query(async ({ ctx, input }) => {
      assertAdminRole(ctx.session.user.role);
      const term = input.search ? `%${input.search}%` : null;
      const rows = await ctx.db
        .select({
          conversation: InboxConversationsTable,
          leadName: LeadsTable.name,
          leadCompany: LeadsTable.company,
        })
        .from(InboxConversationsTable)
        .leftJoin(LeadsTable, eq(LeadsTable.id, InboxConversationsTable.leadId))
        .where(
          and(
            input.owner === "all"
              ? undefined
              : eq(InboxConversationsTable.owner, input.owner),
            term
              ? or(
                  ilike(InboxConversationsTable.contactName, term),
                  ilike(InboxConversationsTable.waId, term),
                  ilike(LeadsTable.name, term),
                  ilike(LeadsTable.company, term),
                )
              : undefined,
          ),
        )
        .orderBy(desc(InboxConversationsTable.lastMessageAt))
        .limit(LIST_LIMIT);
      return rows.map((r) => ({
        ...r.conversation,
        leadName: r.leadName,
        leadCompany: r.leadCompany,
      }));
    }),

  messages: protectedProcedure
    .input(z.object({ conversationId: z.string().uuid() }))
    .query(async ({ ctx, input }) => {
      assertAdminRole(ctx.session.user.role);
      const [row] = await ctx.db
        .select({
          conversation: InboxConversationsTable,
          leadName: LeadsTable.name,
          leadCompany: LeadsTable.company,
          leadPhone: LeadsTable.phone,
          leadEmail: LeadsTable.email,
        })
        .from(InboxConversationsTable)
        .leftJoin(LeadsTable, eq(LeadsTable.id, InboxConversationsTable.leadId))
        .where(eq(InboxConversationsTable.id, input.conversationId));
      if (!row) throw new TRPCError({ code: "NOT_FOUND" });
      const messages = await ctx.db.query.InboxMessagesTable.findMany({
        where: eq(InboxMessagesTable.conversationId, input.conversationId),
        orderBy: asc(InboxMessagesTable.createdAt),
        limit: MESSAGE_LIMIT,
      });
      return { ...row, messages };
    }),

  markRead: protectedProcedure
    .input(z.object({ conversationId: z.string().uuid() }))
    .mutation(async ({ ctx, input }) => {
      assertAdminRole(ctx.session.user.role);
      await ctx.db
        .update(InboxConversationsTable)
        .set({ unreadCount: 0 })
        .where(eq(InboxConversationsTable.id, input.conversationId));
    }),

  /** Reply as the Gateling team. Sending takes the chat over from the AI. */
  reply: protectedProcedure
    .input(z.object({ conversationId: z.string().uuid(), body: bodySchema }))
    .mutation(async ({ ctx, input }) => {
      assertAdminRole(ctx.session.user.role);
      const conversation = await ctx.db.query.InboxConversationsTable.findFirst(
        { where: eq(InboxConversationsTable.id, input.conversationId) },
      );
      if (!conversation) throw new TRPCError({ code: "NOT_FOUND" });
      if (
        conversation.channel === "whatsapp" &&
        (!conversation.lastInboundAt ||
          Date.now() - conversation.lastInboundAt.getTime() >
            WHATSAPP_REPLY_WINDOW_MS)
      ) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "WHATSAPP_WINDOW_CLOSED",
        });
      }
      const [message] = await ctx.db
        .insert(InboxMessagesTable)
        .values({
          conversationId: conversation.id,
          direction: "outbound",
          sender: "admin",
          body: input.body,
          delivery: "pending",
        })
        .returning({ id: InboxMessagesTable.id });
      await ctx.db
        .update(InboxConversationsTable)
        .set({
          owner: "human",
          lastMessagePreview: previewOf(input.body),
          lastMessageAt: new Date(),
        })
        .where(eq(InboxConversationsTable.id, conversation.id));
      await sendEventSafely(
        inboxOutboundRequestedEvent.create({ messageId: message.id }),
        { messageId: message.id },
      );
      return { messageId: message.id };
    }),

  setOwner: protectedProcedure
    .input(
      z.object({
        conversationId: z.string().uuid(),
        owner: z.enum(["ai", "human"]),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      assertAdminRole(ctx.session.user.role);
      await ctx.db
        .update(InboxConversationsTable)
        .set({ owner: input.owner })
        .where(eq(InboxConversationsTable.id, input.conversationId));
    }),

  linkLead: protectedProcedure
    .input(
      z.object({
        conversationId: z.string().uuid(),
        leadId: z.string().uuid().nullable(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      assertAdminRole(ctx.session.user.role);
      await ctx.db
        .update(InboxConversationsTable)
        .set({ leadId: input.leadId })
        .where(eq(InboxConversationsTable.id, input.conversationId));
    }),

  searchLeads: protectedProcedure
    .input(z.object({ query: z.string().trim().min(2).max(100) }))
    .query(async ({ ctx, input }) => {
      assertAdminRole(ctx.session.user.role);
      const term = `%${input.query}%`;
      return ctx.db
        .select({
          id: LeadsTable.id,
          name: LeadsTable.name,
          company: LeadsTable.company,
          phone: LeadsTable.phone,
        })
        .from(LeadsTable)
        .where(
          or(
            ilike(LeadsTable.name, term),
            ilike(LeadsTable.company, term),
            ilike(LeadsTable.phone, term),
          ),
        )
        .limit(10);
    }),

  /** The visitor's own web thread (signed in, or anonymous via the signed cookie), used by the site widget. */
  web: createTRPCRouter({
    thread: baseProcedure.query(async ({ ctx }) => {
      const user = activeUser(ctx.session);
      const visitorId = user ? null : readVisitorId(ctx.cookies);
      const conversation =
        user || visitorId
          ? await ctx.db.query.InboxConversationsTable.findFirst({
              where: webThreadFilter(user?.id ?? null, visitorId),
            })
          : undefined;
      if (!conversation) {
        return { owner: "ai" as const, awaitingReply: false, messages: [] };
      }
      const rows = await ctx.db.query.InboxMessagesTable.findMany({
        where: eq(InboxMessagesTable.conversationId, conversation.id),
        orderBy: asc(InboxMessagesTable.createdAt),
        limit: MESSAGE_LIMIT,
        columns: {
          id: true,
          sender: true,
          body: true,
          createdAt: true,
          screen: true,
        },
      });
      const last = rows.at(-1);
      // A reply is coming only if the agent owns the chat and the last
      // message got past the junk filter (the filter's reason stays private).
      const awaitingReply =
        conversation.owner === "ai" &&
        last?.sender === "customer" &&
        last.screen === null;
      return {
        owner: conversation.owner,
        awaitingReply,
        messages: rows.map(({ id, sender, body, createdAt }) => ({
          id,
          sender,
          body,
          createdAt,
        })),
      };
    }),

    send: baseProcedure
      .input(sendInputSchema)
      .mutation(async ({ ctx, input: rawInput }) => {
        const { guard, data: input } = splitBotGuardFields(rawInput);
        const user = activeUser(ctx.session);
        const ip = clientIpFrom(await headers());

        let visitorId = user ? null : readVisitorId(ctx.cookies);
        let conversation =
          user || visitorId
            ? await ctx.db.query.InboxConversationsTable.findFirst({
                where: webThreadFilter(user?.id ?? null, visitorId),
              })
            : undefined;

        // The first message of a new anonymous thread must come from a human.
        if (!user && !conversation) {
          await requireHumanSubmission("chat", guard, ctx.t);
          visitorId ??= issueVisitorId(ctx.cookies);
        }

        const senderId = user?.id ?? visitorId;
        if (!senderId) throw new TRPCError({ code: "BAD_REQUEST" });
        if (await isSendBurstExceeded(senderId, ip)) {
          throw new TRPCError({
            code: "TOO_MANY_REQUESTS",
            message: ctx.t("common.botGuard.tooManyRequests"),
          });
        }

        conversation ??=
          (
            await ctx.db
              .insert(InboxConversationsTable)
              .values({
                channel: "web",
                userId: user?.id ?? null,
                visitorId: user ? null : visitorId,
                contactName: user ? (user.name ?? user.email) : null,
              })
              .onConflictDoNothing()
              .returning()
          )[0] ??
          (await ctx.db.query.InboxConversationsTable.findFirst({
            where: webThreadFilter(user?.id ?? null, visitorId),
          }));
        if (!conversation) throw new TRPCError({ code: "CONFLICT" });

        const now = new Date();
        const [burst] = await ctx.db
          .select({ total: count() })
          .from(InboxMessagesTable)
          .where(
            and(
              eq(InboxMessagesTable.conversationId, conversation.id),
              eq(InboxMessagesTable.direction, "inbound"),
              gt(
                InboxMessagesTable.createdAt,
                new Date(now.getTime() - WEB_RATE_WINDOW_MS),
              ),
            ),
          );
        if ((burst?.total ?? 0) >= WEB_RATE_LIMIT) {
          throw new TRPCError({ code: "TOO_MANY_REQUESTS" });
        }

        // The thread as it was before this message: what the junk filter compares against.
        const before = await ctx.db.query.InboxMessagesTable.findMany({
          where: eq(InboxMessagesTable.conversationId, conversation.id),
          orderBy: desc(InboxMessagesTable.createdAt),
          limit: RECENT_LIMIT,
          columns: { sender: true, body: true, createdAt: true },
        });
        const recent = before.reverse().map((m) => ({
          text: m.body,
          at: m.createdAt,
          fromCustomer: m.sender === "customer",
        }));

        const message = await recordWebCustomerMessage({
          conversationId: conversation.id,
          body: input.body,
        });

        try {
          const outcome = await routeCustomerMessage(
            {
              conversationId: conversation.id,
              messageId: message.id,
              channel: "web",
              senderId,
              text: input.body,
              recent,
              now,
            },
            intakeDeps,
          );
          console.info("[agent] web intake", {
            conversationId: conversation.id,
            outcome: outcome.kind,
            length: input.body.length,
          });
        } catch (error) {
          // The message is stored; a failed screen must not look like a failed send.
          console.error("[agent] web intake failed", {
            conversationId: conversation.id,
            error: error instanceof Error ? error.message : String(error),
          });
        }
        return { messageId: message.id };
      }),
  }),
});
