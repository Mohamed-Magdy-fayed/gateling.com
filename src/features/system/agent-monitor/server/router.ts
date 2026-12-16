import { env } from "@/env/server";
import { assertAdminRole } from "@/features/system/shared/staff-access";
import { createTRPCRouter, protectedProcedure } from "@/integrations/trpc/init";

import { getTowerSnapshot } from "./service";

/** The AI monitor shows what visitors asked and how the agent answered: admin only. */
const adminProcedure = protectedProcedure.use(({ ctx, next }) => {
  assertAdminRole(ctx.session.user.role);
  return next();
});

export const agentMonitorRouter = createTRPCRouter({
  snapshot: adminProcedure.query(() =>
    getTowerSnapshot({
      url: env.AGENT_TOWER_URL,
      adminKey: env.AGENT_TOWER_ADMIN_KEY,
    }),
  ),
});
