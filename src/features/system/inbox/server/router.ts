import { TRPCError } from "@trpc/server";
import { and, asc, count, desc, eq, gt, ilike, or, sql } from "drizzle-orm";
import { z } from "zod";

import {
  InboxConversationsTable,
  InboxMessagesTable,
  LeadsTable,
} from "@/drizzle/schema";
import { assertAdminRole } from "@/features/system/shared/staff-access";
import {
  inboxOutboundRequestedEvent,
  inboxWebMessageEvent,
} from "@/integrations/inngest/client";
import { sendEventSafely } from "@/integrations/inngest/send";
import { createTRPCRouter, protectedProcedure } from "@/integrations/trpc/init";
import { previewOf } from "./service";

/** WhatsApp only allows free-form replies this long after the customer last wrote. */
export const WHATSAPP_REPLY_WINDOW_MS = 24 * 60 * 60 * 1000;
const LIST_LIMIT = 100;
const MESSAGE_LIMIT = 300;
const MAX_BODY_LENGTH = 4000;
/** Per-visitor cap on widget messages, so the AI cannot be spammed through the site. */
const WEB_RATE_LIMIT = 8;
const WEB_RATE_WINDOW_MS = 60_000;

const bodySchema = z.string().trim().min(1).max(MAX_BODY_LENGTH);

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

  /** The signed-in visitor's own web thread, used by the site widget. */
  web: createTRPCRouter({
    thread: protectedProcedure.query(async ({ ctx }) => {
      const conversation = await ctx.db.query.InboxConversationsTable.findFirst(
        {
          where: and(
            eq(InboxConversationsTable.userId, ctx.session.user.id),
            eq(InboxConversationsTable.channel, "web"),
          ),
        },
      );
      if (!conversation) return { owner: "ai" as const, messages: [] };
      const messages = await ctx.db.query.InboxMessagesTable.findMany({
        where: eq(InboxMessagesTable.conversationId, conversation.id),
        orderBy: asc(InboxMessagesTable.createdAt),
        limit: MESSAGE_LIMIT,
        columns: { id: true, sender: true, body: true, createdAt: true },
      });
      return { owner: conversation.owner, messages };
    }),

    send: protectedProcedure
      .input(z.object({ body: bodySchema }))
      .mutation(async ({ ctx, input }) => {
        const user = ctx.session.user;
        const existing = await ctx.db.query.InboxConversationsTable.findFirst({
          where: and(
            eq(InboxConversationsTable.userId, user.id),
            eq(InboxConversationsTable.channel, "web"),
          ),
        });
        const conversation =
          existing ??
          (
            await ctx.db
              .insert(InboxConversationsTable)
              .values({
                channel: "web",
                userId: user.id,
                contactName: user.name ?? user.email,
              })
              .returning()
          )[0];
        const now = new Date();
        const [recent] = await ctx.db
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
        if ((recent?.total ?? 0) >= WEB_RATE_LIMIT) {
          throw new TRPCError({ code: "TOO_MANY_REQUESTS" });
        }
        const [message] = await ctx.db
          .insert(InboxMessagesTable)
          .values({
            conversationId: conversation.id,
            direction: "inbound",
            sender: "customer",
            body: input.body,
            delivery: "received",
          })
          .returning({ id: InboxMessagesTable.id });
        await ctx.db
          .update(InboxConversationsTable)
          .set({
            lastMessagePreview: previewOf(input.body),
            lastMessageAt: now,
            lastInboundAt: now,
            unreadCount: sql`${InboxConversationsTable.unreadCount} + 1`,
            status: "open",
          })
          .where(eq(InboxConversationsTable.id, conversation.id));
        await sendEventSafely(
          inboxWebMessageEvent.create({
            conversationId: conversation.id,
            messageId: message.id,
          }),
          { conversationId: conversation.id },
        );
        return { messageId: message.id };
      }),
  }),
});
