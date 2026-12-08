import type {
  McpHandlerRequestOptions,
  McpHttpHandler,
} from "@modelcontextprotocol/server";

/**
 * Bounds on how long one MCP HTTP exchange may hold a Vercel function open.
 *
 * Why: a 2026-07-28 client's `subscriptions/listen` POST is answered with an
 * SSE stream that only ends on client abort or `handler.close()`. Our handler
 * is per-request and nothing publishes to its bus, so without a deadline the
 * stream idles on keep-alives until Vercel kills the function at 300s.
 * `handler.close()` ends listen streams gracefully (a `complete` result the
 * client re-listens after) and aborts any modern exchange still in flight.
 */
export const MCP_EXCHANGE_DEADLINE_MS = 60_000;

/** Every tool is a few DB round trips; anything slower is a hang. */
export const MCP_TOOL_TIMEOUT_MS = 30_000;

export class McpToolTimeoutError extends Error {
  constructor(ms: number) {
    super(`Tool timed out after ${ms}ms.`);
    this.name = "McpToolTimeoutError";
  }
}

/**
 * Settles with `work`, or rejects with `McpToolTimeoutError` after `ms`. The
 * underlying work is not cancelled — a slow write may still commit.
 */
export function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  const signal = AbortSignal.timeout(ms);
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(new McpToolTimeoutError(ms));
    signal.addEventListener("abort", onAbort, { once: true });
    work
      .then(resolve, reject)
      .finally(() => signal.removeEventListener("abort", onAbort));
  });
}

function isEventStream(response: Response): boolean {
  return (
    response.headers.get("content-type")?.startsWith("text/event-stream") ??
    false
  );
}

/**
 * `handler.fetch` with a hard deadline: past `deadlineMs` the handler is
 * closed, which ends open streams and aborts in-flight modern exchanges.
 * Plain JSON answers disarm the deadline as soon as they return.
 */
export async function fetchWithDeadline(
  handler: McpHttpHandler,
  request: Request,
  options: McpHandlerRequestOptions,
  deadlineMs: number = MCP_EXCHANGE_DEADLINE_MS,
): Promise<Response> {
  const deadline = setTimeout(() => void handler.close(), deadlineMs);
  try {
    const response = await handler.fetch(request, options);
    if (!isEventStream(response)) clearTimeout(deadline);
    return response;
  } catch (error) {
    clearTimeout(deadline);
    throw error;
  }
}
