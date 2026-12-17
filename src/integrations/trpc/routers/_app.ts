import { z } from "zod";

import { LOCALE_COOKIE_NAME } from "@/features/core/i18n/lib";
import { agentMonitorRouter } from "@/features/system/agent-monitor/server/router";
import { apiKeysRouter } from "@/features/system/api-keys/server/router";
import { dashboardRouter } from "@/features/system/dashboard/server";
import { discoveryRouter } from "@/features/system/discovery/server/router";
import { inboxRouter } from "@/features/system/inbox/server/router";
import { opsRouter } from "@/features/system/ops/server/router";
import { salesRouter } from "@/features/system/sales/server/router";
import { assertAdminRole } from "@/features/system/shared/staff-access";
import {
  createSignedUploadUrl,
  uploadImage,
} from "@/integrations/firebase/storage";
import { baseProcedure, createTRPCRouter, protectedProcedure } from "../init";
import { blogPostsRouter } from "./blog-posts";
import { bookingsRouter } from "./bookings";
import { branchesRouter } from "./branches";
import { caseStudiesRouter } from "./case-studies";
import { clientFeedbackRouter } from "./client-feedback";
import { leadsRouter } from "./leads";
import { servicesMgmtRouter } from "./services-mgmt";
import { settingsRouter } from "./settings";
import { subscribersRouter } from "./subscribers";
import { testimonialsRouter } from "./testimonials";
import { usersRouter } from "./users";

export const appRouter = createTRPCRouter({
  i18n: {
    toggleLocale: baseProcedure
      .input(z.object({ newLocale: z.string() }))
      .mutation(({ ctx, input: { newLocale } }) => {
        ctx.cookies.set(LOCALE_COOKIE_NAME, newLocale, {
          path: "/",
          httpOnly: true,
          sameSite: "lax",
        });
        return { newLocale };
      }),

    getLocale: baseProcedure.query(({ ctx }) => {
      const currentLocale = ctx.cookies.get(LOCALE_COOKIE_NAME)?.value || "en";
      return { currentLocale };
    }),
  },

  uploadImage: protectedProcedure
    .input(
      z.object({
        base64: z.string().min(1),
        mimeType: z.string().startsWith("image/"),
        folder: z.string().min(1).default("uploads"),
      }),
    )
    .mutation(async ({ input }) => {
      const url = await uploadImage(input.base64, input.mimeType, input.folder);
      return { url };
    }),

  createUploadUrl: protectedProcedure
    .input(
      z.object({
        contentType: z.string().min(1),
        folder: z.string().min(1).default("uploads"),
      }),
    )
    // Signed URLs take large (video) uploads and only the admin content
    // editors and the content MCP use them. Feedback/profile forms use
    // `uploadImage`, which stays open to any signed-in user.
    .mutation(async ({ ctx, input }) => {
      assertAdminRole(ctx.session.user.role);
      return createSignedUploadUrl(input.contentType, input.folder);
    }),

  apiKeys: apiKeysRouter,
  bookings: bookingsRouter,
  branches: branchesRouter,
  blogPosts: blogPostsRouter,
  clientFeedback: clientFeedbackRouter,
  caseStudies: caseStudiesRouter,
  dashboard: dashboardRouter,
  discovery: discoveryRouter,
  inbox: inboxRouter,
  leads: leadsRouter,
  ops: opsRouter,
  agentMonitor: agentMonitorRouter,
  sales: salesRouter,
  servicesMgmt: servicesMgmtRouter,
  settings: settingsRouter,
  subscribers: subscribersRouter,
  testimonials: testimonialsRouter,
  users: usersRouter,
});

export type AppRouter = typeof appRouter;
