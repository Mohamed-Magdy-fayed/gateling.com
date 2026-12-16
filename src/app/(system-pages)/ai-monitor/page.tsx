import { AgentMonitorPage } from "@/features/system/agent-monitor/admin/agent-monitor-page";
import { HydrateClient } from "@/integrations/trpc/server";

export default function AiMonitorPage() {
  return (
    <HydrateClient>
      <AgentMonitorPage />
    </HydrateClient>
  );
}
