import {
  getTowerConfig,
  saveTowerKeys,
} from "@/features/system/agent/server/tower-config";
import { assertAdminRole } from "@/features/system/shared/staff-access";
import { createTRPCRouter, protectedProcedure } from "@/integrations/trpc/init";

import { rotateTowerKeys } from "./rotate";
import { getTowerSnapshot } from "./service";

/** The AI monitor shows what visitors asked and how the agent answered: admin only. */
const adminProcedure = protectedProcedure.use(({ ctx, next }) => {
  assertAdminRole(ctx.session.user.role);
  return next();
});

export const agentMonitorRouter = createTRPCRouter({
  snapshot: adminProcedure.query(async () => {
    const config = await getTowerConfig();
    return getTowerSnapshot({
      url: config?.url,
      adminKey: config?.adminKey ?? undefined,
    });
  }),
  /** New tower keys nobody sees: the tower stores their hashes, the site stores them encrypted. */
  rotateKeys: adminProcedure.mutation(async () =>
    rotateTowerKeys({ config: await getTowerConfig(), save: saveTowerKeys }),
  ),
});
