import { beforeEach, describe, expect, test, vi } from "vitest";

const env = vi.hoisted(() => ({
  OPENROUTER_API_KEY: "sk-or-test-key" as string | undefined,
  OPENROUTER_MODEL: undefined as string | undefined,
  OPENROUTER_PAID_FALLBACK_MODEL: undefined as string | undefined,
  BASE_URL: "https://gateling.test",
}));
vi.mock("@/env/server", () => ({ env }));
const tower = vi.hoisted(() => ({
  config: null as null | {
    url: string;
    siteKey: string;
    adminKey: string | null;
  },
}));
vi.mock("./tower-config", () => ({ getTowerConfig: async () => tower.config }));

import {
  chatCompletion,
  DEFAULT_OPENROUTER_MODEL,
  FALLBACK_OPENROUTER_MODEL,
  OPENROUTER_URL,
  OpenRouterError,
  parseModelJson,
} from "./openrouter";

type Reply = { status?: number; body?: unknown; throws?: Error };

function scripted(replies: Reply[]) {
  const queue = [...replies];
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fetchImpl = vi.fn(
    async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init: init ?? {} });
      const next = queue.shift();
      if (!next) throw new Error("no scripted reply");
      if (next.throws) throw next.throws;
      return new Response(JSON.stringify(next.body ?? {}), {
        status: next.status ?? 200,
      });
    },
  ) as unknown as typeof fetch;
  return { fetchImpl, calls };
}

const ok = (content: string, model = "vendor/model:free"): Reply => ({
  body: { model, choices: [{ message: { content } }] },
});

const messages = [{ role: "user" as const, content: "hello" }];

beforeEach(() => {
  env.OPENROUTER_API_KEY = "sk-or-test-key";
  env.OPENROUTER_MODEL = undefined;
  env.OPENROUTER_PAID_FALLBACK_MODEL = undefined;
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
    expect(body.model).toBe("nvidia/nemotron-3-ultra-550b-a55b:free");
    expect(body.reasoning).toEqual({ enabled: false });
    expect(body.response_format).toEqual({ type: "json_object" });
    expect(body.messages).toEqual(messages);
  });

  test("uses OPENROUTER_MODEL when set", async () => {
    env.OPENROUTER_MODEL = "vendor/other:free";
    const { fetchImpl, calls } = scripted([ok("{}")]);
    await chatCompletion({ messages, fetchImpl });
    expect(JSON.parse(String(calls[0].init.body)).model).toBe(
      "vendor/other:free",
    );
  });

  test("refuses to run without a key", async () => {
    env.OPENROUTER_API_KEY = undefined;
    const { fetchImpl } = scripted([]);
    await expect(chatCompletion({ messages, fetchImpl })).rejects.toMatchObject(
      {
        code: "not_configured",
      },
    );
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  test.each([429, 500, 503])(
    "retries once on %i and then succeeds",
    async (status) => {
      vi.spyOn(console, "warn").mockImplementation(() => undefined);
      const { fetchImpl } = scripted([
        { status, body: { error: { message: "busy" } } },
        ok("{}"),
      ]);
      const result = await chatCompletion({
        messages,
        fetchImpl,
        retryDelayMs: 0,
      });
      expect(result.attempts).toBe(2);
      expect(fetchImpl).toHaveBeenCalledTimes(2);
    },
  );

  test("gives up after one retry and one fallback attempt", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { fetchImpl } = scripted([
      { status: 429 },
      { status: 429 },
      { status: 429 },
      ok("{}"),
    ]);
    await expect(
      chatCompletion({ messages, fetchImpl, retryDelayMs: 0 }),
    ).rejects.toMatchObject({ code: "http", status: 429 });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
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
    const result = await chatCompletion({
      messages,
      fetchImpl,
      retryDelayMs: 0,
    });
    expect(result.attempts).toBe(2);
  });

  test("a network error is not retried on the same model", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { fetchImpl } = scripted([
      { throws: new Error("boom") },
      { throws: new Error("boom") },
      ok("{}"),
    ]);
    await expect(
      chatCompletion({ messages, fetchImpl, retryDelayMs: 0 }),
    ).rejects.toMatchObject({ code: "network" });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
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
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { fetchImpl } = scripted([ok("   "), ok("   "), ok("   ")]);
    await expect(
      chatCompletion({ messages, fetchImpl, retryDelayMs: 0 }),
    ).rejects.toBeInstanceOf(OpenRouterError);
  });

  test("never logs the key or the message text", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const error = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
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

describe("fallback model", () => {
  const usedModels = (calls: Array<{ init: RequestInit }>) =>
    calls.map((c) => JSON.parse(String(c.init.body)).model);

  test("the default is Nemotron Ultra and the fallback is super-vl", () => {
    expect(DEFAULT_OPENROUTER_MODEL).toBe(
      "nvidia/nemotron-3-ultra-550b-a55b:free",
    );
    expect(FALLBACK_OPENROUTER_MODEL).toBe("nvidia/nemotron-3.5-super-vl:free");
  });

  test("falls back after the primary's retry fails on 429 and reports the model used", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { fetchImpl, calls } = scripted([
      { status: 429 },
      { status: 429 },
      ok('{"reply":"hi"}', FALLBACK_OPENROUTER_MODEL),
    ]);
    const result = await chatCompletion({
      messages,
      fetchImpl,
      retryDelayMs: 0,
    });
    expect(result.model).toBe(FALLBACK_OPENROUTER_MODEL);
    expect(result.attempts).toBe(3);
    expect(usedModels(calls)).toEqual([
      DEFAULT_OPENROUTER_MODEL,
      DEFAULT_OPENROUTER_MODEL,
      FALLBACK_OPENROUTER_MODEL,
    ]);
    expect(JSON.parse(String(calls[2].init.body)).reasoning).toEqual({
      enabled: false,
    });
    expect(warn).toHaveBeenCalledWith(
      `[agent] openrouter fallback to ${FALLBACK_OPENROUTER_MODEL} (http 429)`,
    );
  });

  test("falls back on a 5xx", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { fetchImpl } = scripted([
      { status: 503 },
      { status: 503 },
      ok("{}", FALLBACK_OPENROUTER_MODEL),
    ]);
    const result = await chatCompletion({
      messages,
      fetchImpl,
      retryDelayMs: 0,
    });
    expect(result.model).toBe(FALLBACK_OPENROUTER_MODEL);
  });

  test("falls back on empty content after its retry", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { fetchImpl, calls } = scripted([
      ok("  "),
      ok("  "),
      ok("{}", FALLBACK_OPENROUTER_MODEL),
    ]);
    const result = await chatCompletion({
      messages,
      fetchImpl,
      retryDelayMs: 0,
    });
    expect(result.model).toBe(FALLBACK_OPENROUTER_MODEL);
    expect(usedModels(calls).at(-1)).toBe(FALLBACK_OPENROUTER_MODEL);
  });

  test("falls back on a timeout", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    let n = 0;
    const fetchImpl = vi.fn(
      (_url: string | URL | Request, init?: RequestInit) => {
        n += 1;
        if (n === 1) {
          return new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () =>
              reject(new DOMException("aborted", "AbortError")),
            );
          });
        }
        return Promise.resolve(
          new Response(
            JSON.stringify(ok("{}", FALLBACK_OPENROUTER_MODEL).body),
          ),
        );
      },
    ) as unknown as typeof fetch;
    const result = await chatCompletion({ messages, fetchImpl, timeoutMs: 10 });
    expect(result.model).toBe(FALLBACK_OPENROUTER_MODEL);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  test("the fallback gets its own, longer timeout", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const hang = (init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () =>
          reject(new DOMException("aborted", "AbortError")),
        );
      });
    let n = 0;
    const fetchImpl = vi.fn(
      (_url: string | URL | Request, init?: RequestInit) => {
        n += 1;
        if (n === 1) return hang(init);
        // The fallback answers after the primary's timeout but within its own.
        return new Promise<Response>((resolve) =>
          setTimeout(
            () =>
              resolve(
                new Response(
                  JSON.stringify(ok("{}", FALLBACK_OPENROUTER_MODEL).body),
                ),
              ),
            30,
          ),
        );
      },
    ) as unknown as typeof fetch;
    const result = await chatCompletion({
      messages,
      fetchImpl,
      timeoutMs: 10,
      fallbackTimeoutMs: 200,
    });
    expect(result.model).toBe(FALLBACK_OPENROUTER_MODEL);
    expect(result.attempts).toBe(2);
  });

  test("falls back on a network error", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { fetchImpl } = scripted([
      { throws: new Error("boom") },
      ok("{}", FALLBACK_OPENROUTER_MODEL),
    ]);
    const result = await chatCompletion({
      messages,
      fetchImpl,
      retryDelayMs: 0,
    });
    expect(result.model).toBe(FALLBACK_OPENROUTER_MODEL);
  });

  test("a 401 does not fall back", async () => {
    const { fetchImpl } = scripted([{ status: 401 }, ok("{}")]);
    await expect(
      chatCompletion({ messages, fetchImpl, retryDelayMs: 0 }),
    ).rejects.toMatchObject({ code: "http", status: 401 });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  test("no fallback when the primary already is the fallback model", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    env.OPENROUTER_MODEL = FALLBACK_OPENROUTER_MODEL;
    const { fetchImpl } = scripted([
      { status: 429 },
      { status: 429 },
      ok("{}"),
    ]);
    await expect(
      chatCompletion({ messages, fetchImpl, retryDelayMs: 0 }),
    ).rejects.toMatchObject({ code: "http", status: 429 });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  test("Muse Ember keeps its reasoning; it refuses reasoning turned off", async () => {
    env.OPENROUTER_MODEL = "meta/muse-ember-1.1:free";
    const { fetchImpl, calls } = scripted([ok("{}")]);
    await chatCompletion({ messages, fetchImpl });
    expect(JSON.parse(String(calls[0].init.body)).reasoning).toBeUndefined();
  });

  test("logs OpenRouter's error text with the status", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { fetchImpl } = scripted([
      { status: 401, body: { error: { code: 401, message: "No auth" } } },
    ]);
    await expect(
      chatCompletion({ messages, fetchImpl, retryDelayMs: 0 }),
    ).rejects.toMatchObject({ code: "http", status: 401 });
    expect(warn).toHaveBeenCalledWith(
      `[agent] openrouter ${DEFAULT_OPENROUTER_MODEL} answered 401: No auth`,
    );
  });

  test("a model refusal (404) moves on to the next free model at once", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { fetchImpl, calls } = scripted([
      { status: 404 },
      ok('{"reply":"hi"}', FALLBACK_OPENROUTER_MODEL),
    ]);
    const result = await chatCompletion({
      messages,
      fetchImpl,
      retryDelayMs: 0,
    });
    expect(result.model).toBe(FALLBACK_OPENROUTER_MODEL);
    expect(usedModels(calls)).toEqual([
      DEFAULT_OPENROUTER_MODEL,
      FALLBACK_OPENROUTER_MODEL,
    ]);
    expect(warn).toHaveBeenCalledWith(
      `[agent] openrouter fallback to ${FALLBACK_OPENROUTER_MODEL} (http 404)`,
    );
  });
});

describe("paid last step", () => {
  const PAID = "z-ai/glm-5.3-flash";
  const usedModels = (calls: Array<{ init: RequestInit }>) =>
    calls.map((c) => JSON.parse(String(c.init.body)).model);

  test("unset, nothing paid runs when every free model fails", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { fetchImpl, calls } = scripted([
      { status: 429 },
      { status: 429 },
      { status: 429 },
      ok("{}", PAID),
    ]);
    await expect(
      chatCompletion({ messages, fetchImpl, retryDelayMs: 0 }),
    ).rejects.toMatchObject({ code: "http", status: 429 });
    expect(usedModels(calls)).not.toContain(PAID);
  });

  test("set, it runs once after every free model fails at the daily cap", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    env.OPENROUTER_PAID_FALLBACK_MODEL = PAID;
    const { fetchImpl, calls } = scripted([
      { status: 429 },
      { status: 429 },
      { status: 429 },
      ok('{"reply":"hi"}', PAID),
    ]);
    const result = await chatCompletion({
      messages,
      fetchImpl,
      retryDelayMs: 0,
    });
    expect(result.model).toBe(PAID);
    expect(usedModels(calls)).toEqual([
      DEFAULT_OPENROUTER_MODEL,
      DEFAULT_OPENROUTER_MODEL,
      FALLBACK_OPENROUTER_MODEL,
      PAID,
    ]);
  });

  test("set, it is not used while a free model answers", async () => {
    env.OPENROUTER_PAID_FALLBACK_MODEL = PAID;
    const { fetchImpl, calls } = scripted([ok("{}")]);
    await chatCompletion({ messages, fetchImpl, retryDelayMs: 0 });
    expect(usedModels(calls)).toEqual([DEFAULT_OPENROUTER_MODEL]);
  });

  test("set, a 401 still stops at once", async () => {
    env.OPENROUTER_PAID_FALLBACK_MODEL = PAID;
    const { fetchImpl } = scripted([{ status: 401 }, ok("{}", PAID)]);
    await expect(
      chatCompletion({ messages, fetchImpl, retryDelayMs: 0 }),
    ).rejects.toMatchObject({ code: "http", status: 401 });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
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
    expect(parseModelJson('```json\n{"reply":"x"}\n```')).toEqual({
      reply: "x",
    });
    expect(parseModelJson('```\n{"reply":"x"}\n```')).toEqual({ reply: "x" });
  });

  test("parses JSON with chatter around it", () => {
    expect(
      parseModelJson('Sure! Here you go: {"reply":"x"} Hope it helps.'),
    ).toEqual({ reply: "x" });
  });

  test("returns undefined for anything that is not a JSON object", () => {
    expect(parseModelJson("just words")).toBeUndefined();
    expect(parseModelJson("")).toBeUndefined();
    expect(parseModelJson("[1,2]")).toBeUndefined();
    expect(parseModelJson("42")).toBeUndefined();
    expect(parseModelJson("{broken")).toBeUndefined();
  });
});

describe("agent tower", () => {
  beforeEach(() => {
    tower.config = null;
  });

  test("sends the chat to the tower with the sender id when its settings are on", async () => {
    tower.config = {
      url: "https://tower.test",
      siteKey: "tower-key",
      adminKey: null,
    };
    const { fetchImpl, calls } = scripted([
      ok('{"reply":"hi","action":{"type":"none"}}', "ultra"),
    ]);
    const result = await chatCompletion({
      messages: [{ role: "user", content: "hello" }],
      senderId: "conv-1",
      fetchImpl,
      retryDelayMs: 0,
    });
    expect(result.model).toBe("ultra");
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe("https://tower.test/v1/chat/completions");
    const sent = JSON.parse(String(calls[0]?.init.body));
    expect(sent.user).toBe("conv-1");
    expect(
      (calls[0]?.init.headers as Record<string, string>).Authorization,
    ).toBe("Bearer tower-key");
  });

  test("falls back to OpenRouter when the tower fails", async () => {
    tower.config = {
      url: "https://tower.test",
      siteKey: "tower-key",
      adminKey: null,
    };
    const { fetchImpl, calls } = scripted([
      { status: 502 },
      ok('{"reply":"hi","action":{"type":"none"}}'),
    ]);
    const result = await chatCompletion({
      messages: [{ role: "user", content: "hello" }],
      fetchImpl,
      retryDelayMs: 0,
    });
    expect(result.content).toContain("hi");
    expect(calls[1]?.url).toBe(OPENROUTER_URL);
  });
});
