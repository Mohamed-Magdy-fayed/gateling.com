import { mcpRoute } from "@/features/system/api-keys/server/mcp-route";
import { buildOpsMcpServer } from "@/features/system/ops/server/mcp-server";

/**
 * `/api/mcp/ops` — the operations Model Context Protocol endpoint. Needs a
 * key with the `ops` scope, granted explicitly on /settings. See docs/ops-mcp.md.
 */
const serve = mcpRoute("ops", buildOpsMcpServer, "[api/mcp/ops]");

export { serve as GET, serve as POST, serve as DELETE };
