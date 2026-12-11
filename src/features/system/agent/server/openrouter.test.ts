import { beforeEach, describe, expect, test, vi } from "vitest";

const env = vi.hoisted(() => ({
  OPENROUTER_API_KEY: "sk-or-test-key" as string | undefined,
  OPENROUTER_MODEL: undefined as string | undefined,
  BASE_URL: "https://gateling.test",
}));
vi.mock("@/env/server", () => ({ env }));

import {
  chatCompletion,
  OPENROUTER_URL,
  OpenRouterError,
  parseModelJson,
} from "./openrouter";

type Reply = { status?: number; body?: unknown; throws?: Error };

function scripted(replies: Reply[]) {
  const queue = [...replies];
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    const next = queue.shift();
    if (!next) throw new Error("no scripted reply");
    if (next.throws) throw next.throws;
    return new Response(JSON.stringify(next.body ?? {}), {
      status: next.status ?? 200,
    });
  }) as unknown as typeof fetch;
  return { fetchImpl, calls };
}

const ok = (content: string, model = "vendor/model:free"): Reply => ({
  body: { model, choices: [{ message: { content } }] },
});

const messages = [{ role: "user" as const, content: "hello" }];

beforeEach(() => {
  env.OPENROUTER_API_KEY = "sk-or-test-key";
  env.OPENROUTER_MODEL = undefined;
  vi.restoreAllMocks();
});

describe("chatCompletion", () => {
  test("posts to OpenRouter with the key, the free router and a JSON response format", async () => {
    const { fetchImpl, calls } = scripted([ok('{"reply":"hi"}')]);
    const result = await chatCompletion({ messages, fetchImpl });

    expect(result).toEqual({
      content: '{"reply":"hi"}',
      model: "vendor/model:free",
      attempts: 1,
    });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(OPENROUTER_URL);
    const headers = calls[0].init.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer sk-or-test-key");
    const body = JSON.parse(String(calls[0].init.body));
    expect(body.model).toBe("nvidia/nemotron-3.5-lightning:free");
    expect(body.response_format).toEqual({ type: "json_object" });
    expect(body.messages).toEqual(messages);
  });

  test("uses OPENROUTER_MODEL when set", async () => {
    env.OPENROUTER_MODEL = "nvidia/nemotron-3.5-lightning:free";
    const { fetchImpl, calls } = scripted([ok("{}")]);
    await chatCompletion({ messages, fetchImpl });
    expect(JSON.parse(String(calls[0].init.body)).model).toBe(
      "nvidia/nemotron-3.5-lightning:free",
    );
  });

  test("refuses to run without a key", async () => {
    env.OPENROUTER_API_KEY = undefined;
    const { fetchImpl } = scripted([]);
    await expect(chatCompletion({ messages, fetchImpl })).rejects.toMatchObject({
      code: "not_configured",
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  test.each([429, 500, 503])("retries once on %i and then succeeds", async (status) => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { fetchImpl } = scripted([
      { status, body: { error: { message: "busy" } } },
      ok("{}"),
    ]);
    const result = await chatCompletion({ messages, fetchImpl, retryDelayMs: 0 });
    expect(result.attempts).toBe(2);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  test("gives up after one retry", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { fetchImpl } = scripted([{ status: 429 }, { status: 429 }, ok("{}")]);
    await expect(
      chatCompletion({ messages, fetchImpl, retryDelayMs: 0 }),
    ).rejects.toMatchObject({ code: "http", status: 429 });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  test("does not retry a 4xx other than 429", async () => {
    const { fetchImpl } = scripted([{ status: 401 }, ok("{}")]);
    await expect(
      chatCompletion({ messages, fetchImpl, retryDelayMs: 0 }),
    ).rejects.toMatchObject({ code: "http", status: 401 });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  test("treats a 200 carrying a 429 error body as a retryable failure", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { fetchImpl } = scripted([
      { status: 200, body: { error: { code: 429, message: "rate limited" } } },
      ok("{}"),
    ]);
    const result = await chatCompletion({ messages, fetchImpl, retryDelayMs: 0 });
    expect(result.attempts).toBe(2);
  });

  test("a network error is not retried", async () => {
    const { fetchImpl } = scripted([{ throws: new Error("boom") }, ok("{}")]);
    await expect(
      chatCompletion({ messages, fetchImpl, retryDelayMs: 0 }),
    ).rejects.toMatchObject({ code: "network" });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  test("aborts a slow request after the timeout", async () => {
    const fetchImpl = vi.fn(
      (_url: string | URL | Request, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () =>
            reject(new DOMException("aborted", "AbortError")),
          );
        }),
    ) as unknown as typeof fetch;
    await expect(
      chatCompletion({ messages, fetchImpl, timeoutMs: 10 }),
    ).rejects.toMatchObject({ code: "timeout" });
  });

  test("empty content is an error", async () => {
    const { fetchImpl } = scripted([ok("   ")]);
    await expect(chatCompletion({ messages, fetchImpl })).rejects.toBeInstanceOf(
      OpenRouterError,
    );
  });

  test("never logs the key or the message text", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { fetchImpl } = scripted([{ status: 503 }, { status: 503 }]);
    await chatCompletion({
      messages: [{ role: "user", content: "my secret question" }],
      fetchImpl,
      retryDelayMs: 0,
    }).catch(() => undefined);
    const logged = JSON.stringify([...warn.mock.calls, ...error.mock.calls]);
    expect(logged).not.toContain("sk-or-test-key");
    expect(logged).not.toContain("my secret question");
  });
});

describe("parseModelJson", () => {
  test("parses plain JSON", () => {
    expect(parseModelJson('{"reply":"x","action":{"type":"none"}}')).toEqual({
      reply: "x",
      action: { type: "none" },
    });
  });

  test("parses JSON wrapped in a code fence", () => {
    expect(parseModelJson('```json\n{"reply":"x"}\n```')).toEqual({ reply: "x" });
    expect(parseModelJson('```\n{"reply":"x"}\n```')).toEqual({ reply: "x" });
  });

  test("parses JSON with chatter around it", () => {
    expect(parseModelJson('Sure! Here you go: {"reply":"x"} Hope it helps.')).toEqual(
      { reply: "x" },
    );
  });

  test("returns undefined for anything that is not a JSON object", () => {
    expect(parseModelJson("just words")).toBeUndefined();
    expect(parseModelJson("")).toBeUndefined();
    expect(parseModelJson("[1,2]")).toBeUndefined();
    expect(parseModelJson("42")).toBeUndefined();
    expect(parseModelJson("{broken")).toBeUndefined();
  });
});
