import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { describe, expect, it } from "vitest";

import {
  fetchWithDeadline,
  McpToolTimeoutError,
  withTimeout,
} from "./mcp-deadline";

const MODERN = "2026-07-28";

function newHandler() {
  return createMcpHandler(
    () => new McpServer({ name: "test", version: "0.0.0" }),
  );
}

/** The POST a 2026-07-28 client (e.g. a claude.ai connector) sends to subscribe. */
function listenRequest(): Request {
  return new Request("http://localhost/api/mcp/sales", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "mcp-protocol-version": MODERN,
      "mcp-method": "subscriptions/listen",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "subscriptions/listen",
      params: {
        notifications: { toolsListChanged: true },
        _meta: {
          "io.modelcontextprotocol/protocolVersion": MODERN,
          "io.modelcontextprotocol/clientInfo": { name: "test", version: "0" },
          "io.modelcontextprotocol/clientCapabilities": {},
        },
      },
    }),
  });
}

const PENDING = Symbol("pending");
const settledWithin = <T>(promise: Promise<T>, ms: number) =>
  Promise.race([
    promise,
    new Promise<typeof PENDING>((resolve) =>
      setTimeout(() => resolve(PENDING), ms),
    ),
  ]);

async function readAll(response: Response): Promise<string> {
  return await response.text();
}

describe("subscriptions/listen on a per-request handler", () => {
  // The 300s Vercel timeouts: the stream never ends on its own.
  it("stays open indefinitely without a deadline", async () => {
    const handler = newHandler();
    const response = await handler.fetch(listenRequest());
    expect(response.headers.get("content-type")).toContain("text/event-stream");

    const body = readAll(response);
    expect(await settledWithin(body, 300)).toBe(PENDING);

    await handler.close();
    await body;
  });

  it("closes gracefully once the deadline passes", async () => {
    const handler = newHandler();
    const response = await fetchWithDeadline(handler, listenRequest(), {}, 100);
    expect(response.headers.get("content-type")).toContain("text/event-stream");

    const body = await settledWithin(readAll(response), 2_000);
    expect(body).not.toBe(PENDING);
    expect(body).toContain("notifications/subscriptions/acknowledged");
    expect(body).toContain('"resultType":"complete"');
  });
});

describe("withTimeout", () => {
  it("passes through work that settles in time", async () => {
    await expect(withTimeout(Promise.resolve(42), 1_000)).resolves.toBe(42);
    await expect(
      withTimeout(Promise.reject(new Error("boom")), 1_000),
    ).rejects.toThrow("boom");
  });

  it("rejects hung work with McpToolTimeoutError", async () => {
    const hung = new Promise<never>(() => {});
    await expect(withTimeout(hung, 50)).rejects.toBeInstanceOf(
      McpToolTimeoutError,
    );
  });
});
