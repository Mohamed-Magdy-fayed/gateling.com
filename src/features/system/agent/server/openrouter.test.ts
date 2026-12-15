import { beforeEach, describe, expect, test, vi } from "vitest";

const env = vi.hoisted(() => ({
  OPENROUTER_API_KEY: "sk-or-test-key" as string | undefined,
  OPENROUTER_MODEL: undefined as string | undefined,
  NVIDIA_API_KEY: undefined as string | undefined,
  GOOGLE_API_KEY: undefined as string | undefined,
  BASE_URL: "https://gateling.test",
}));
vi.mock("@/env/server", () => ({ env }));

import {
  buildModelChain,
  chatCompletion,
  DEFAULT_OPENROUTER_MODEL,
  FALLBACK_OPENROUTER_MODEL,
  OPENROUTER_URL,
  OpenRouterError,
  PROVIDER_URLS,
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
  env.NVIDIA_API_KEY = undefined;
  env.GOOGLE_API_KEY = undefined;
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
    expect(body.model).toBe("meta/muse-ember-1.1:free");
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
    const result = await chatCompletion({ messages, fetchImpl, retryDelayMs: 0 });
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

describe("fallback model", () => {
  const usedModels = (calls: Array<{ init: RequestInit }>) =>
    calls.map((c) => JSON.parse(String(c.init.body)).model);

  test("the default is Muse Ember and the first fallback is ultra", () => {
    expect(DEFAULT_OPENROUTER_MODEL).toBe("meta/muse-ember-1.1:free");
    expect(FALLBACK_OPENROUTER_MODEL).toBe(
      "nvidia/nemotron-3-ultra-550b-a55b:free",
    );
  });

  test("falls back after the primary's retry fails on 429 and reports the model used", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { fetchImpl, calls } = scripted([
      { status: 429 },
      { status: 429 },
      ok('{"reply":"hi"}', FALLBACK_OPENROUTER_MODEL),
    ]);
    const result = await chatCompletion({ messages, fetchImpl, retryDelayMs: 0 });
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
      `[agent] model fallback to openrouter/${FALLBACK_OPENROUTER_MODEL} (http 429)`,
    );
  });

  test("falls back on a 5xx", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { fetchImpl } = scripted([
      { status: 503 },
      { status: 503 },
      ok("{}", FALLBACK_OPENROUTER_MODEL),
    ]);
    const result = await chatCompletion({ messages, fetchImpl, retryDelayMs: 0 });
    expect(result.model).toBe(FALLBACK_OPENROUTER_MODEL);
  });

  test("falls back on empty content after its retry", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { fetchImpl, calls } = scripted([
      ok("  "),
      ok("  "),
      ok("{}", FALLBACK_OPENROUTER_MODEL),
    ]);
    const result = await chatCompletion({ messages, fetchImpl, retryDelayMs: 0 });
    expect(result.model).toBe(FALLBACK_OPENROUTER_MODEL);
    expect(usedModels(calls).at(-1)).toBe(FALLBACK_OPENROUTER_MODEL);
  });

  test("falls back on a timeout", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    let n = 0;
    const fetchImpl = vi.fn((_url: string | URL | Request, init?: RequestInit) => {
      n += 1;
      if (n === 1) {
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () =>
            reject(new DOMException("aborted", "AbortError")),
          );
        });
      }
      return Promise.resolve(
        new Response(JSON.stringify(ok("{}", FALLBACK_OPENROUTER_MODEL).body)),
      );
    }) as unknown as typeof fetch;
    const result = await chatCompletion({ messages, fetchImpl, timeoutMs: 10 });
    expect(result.model).toBe(FALLBACK_OPENROUTER_MODEL);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  test("falls back on a network error", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { fetchImpl } = scripted([
      { throws: new Error("boom") },
      ok("{}", FALLBACK_OPENROUTER_MODEL),
    ]);
    const result = await chatCompletion({ messages, fetchImpl, retryDelayMs: 0 });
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
    const { fetchImpl } = scripted([{ status: 429 }, { status: 429 }, ok("{}")]);
    await expect(
      chatCompletion({ messages, fetchImpl, retryDelayMs: 0 }),
    ).rejects.toMatchObject({ code: "http", status: 429 });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});

describe("model chain (Hermes order)", () => {
  const used = (calls: Array<{ url: string; init: RequestInit }>) =>
    calls.map((c) => [c.url, JSON.parse(String(c.init.body)).model]);

  test("lists only the steps whose provider key is set", () => {
    expect(buildModelChain().map((s) => s.model)).toEqual([
      "meta/muse-ember-1.1:free",
      "nvidia/nemotron-3-ultra-550b-a55b:free",
    ]);
    env.NVIDIA_API_KEY = "nvapi-test";
    env.GOOGLE_API_KEY = "google-test";
    expect(buildModelChain()).toEqual([
      { provider: "openrouter", model: "meta/muse-ember-1.1:free" },
      { provider: "openrouter", model: "nvidia/nemotron-3-ultra-550b-a55b:free" },
      { provider: "nvidia", model: "moonshotai/kimi-k3.1-pro" },
      { provider: "nvidia", model: "stepfun-ai/step-5-preview" },
      { provider: "nvidia", model: "minimaxai/minimax-m3.1-flash" },
      { provider: "gemini", model: "gemini-3.8-flash" },
    ]);
    env.OPENROUTER_API_KEY = undefined;
    expect(buildModelChain()[0]).toEqual({
      provider: "nvidia",
      model: "moonshotai/kimi-k3.1-pro",
    });
  });

  test("never adds a paid OpenRouter model", () => {
    env.NVIDIA_API_KEY = "nvapi-test";
    env.GOOGLE_API_KEY = "google-test";
    const openrouter = buildModelChain().filter((s) => s.provider === "openrouter");
    expect(openrouter.every((s) => s.model.endsWith(":free"))).toBe(true);
  });

  test("walks on to NVIDIA with its own key and a plain request body", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    env.NVIDIA_API_KEY = "nvapi-test";
    const { fetchImpl, calls } = scripted([
      { status: 429 },
      { status: 429 },
      { status: 503 },
      ok('{"reply":"hi"}', "moonshotai/kimi-k3.1-pro"),
    ]);
    const result = await chatCompletion({ messages, fetchImpl, retryDelayMs: 0 });
    expect(result).toEqual({
      content: '{"reply":"hi"}',
      model: "moonshotai/kimi-k3.1-pro",
      attempts: 4,
    });
    expect(used(calls).at(-1)).toEqual([
      PROVIDER_URLS.nvidia,
      "moonshotai/kimi-k3.1-pro",
    ]);
    const last = calls[3].init;
    expect((last.headers as Record<string, string>).Authorization).toBe(
      "Bearer nvapi-test",
    );
    expect((last.headers as Record<string, string>)["HTTP-Referer"]).toBeUndefined();
    const body = JSON.parse(String(last.body));
    expect(body.reasoning).toBeUndefined();
    expect(body.response_format).toBeUndefined();
  });

  test("a refused OpenRouter key skips its other steps but not other providers", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    env.NVIDIA_API_KEY = "nvapi-test";
    const { fetchImpl, calls } = scripted([
      { status: 401 },
      ok("{}", "moonshotai/kimi-k3.1-pro"),
    ]);
    const result = await chatCompletion({ messages, fetchImpl, retryDelayMs: 0 });
    expect(result.model).toBe("moonshotai/kimi-k3.1-pro");
    expect(used(calls).map(([, model]) => model)).toEqual([
      "meta/muse-ember-1.1:free",
      "moonshotai/kimi-k3.1-pro",
    ]);
  });

  test("a 404 on one step moves on to the next step", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    env.NVIDIA_API_KEY = "nvapi-test";
    env.GOOGLE_API_KEY = "google-test";
    const { fetchImpl, calls } = scripted([
      { status: 429 },
      { status: 429 },
      { status: 429 },
      { status: 404 },
      { status: 404 },
      { status: 404 },
      ok("{}", "gemini-3.8-flash"),
    ]);
    const result = await chatCompletion({ messages, fetchImpl, retryDelayMs: 0 });
    expect(result.model).toBe("gemini-3.8-flash");
    expect(calls.at(-1)?.url).toBe(PROVIDER_URLS.gemini);
    expect(
      (calls.at(-1)?.init.headers as Record<string, string>).Authorization,
    ).toBe("Bearer google-test");
  });

  test("throws the last error when every step fails", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    env.NVIDIA_API_KEY = "nvapi-test";
    const { fetchImpl } = scripted([
      { status: 429 },
      { status: 429 },
      { status: 429 },
      { status: 500 },
      { status: 500 },
      { status: 502 },
    ]);
    await expect(
      chatCompletion({ messages, fetchImpl, retryDelayMs: 0 }),
    ).rejects.toMatchObject({ code: "http", status: 502 });
    expect(fetchImpl).toHaveBeenCalledTimes(6);
  });

  test("stops walking the chain when the time budget is spent", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    env.NVIDIA_API_KEY = "nvapi-test";
    const { fetchImpl } = scripted([{ status: 503 }, ok("{}")]);
    await expect(
      chatCompletion({ messages, fetchImpl, retryDelayMs: 0, budgetMs: 1 }),
    ).rejects.toMatchObject({ code: "http", status: 503 });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  test("no provider key at all is not_configured", async () => {
    env.OPENROUTER_API_KEY = undefined;
    const { fetchImpl } = scripted([]);
    await expect(chatCompletion({ messages, fetchImpl })).rejects.toMatchObject({
      code: "not_configured",
    });
  });

  test("never logs any provider key", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    env.NVIDIA_API_KEY = "nvapi-test";
    env.GOOGLE_API_KEY = "google-test";
    const { fetchImpl } = scripted(Array(8).fill({ status: 503 }));
    await chatCompletion({ messages, fetchImpl, retryDelayMs: 0 }).catch(
      () => undefined,
    );
    const logged = JSON.stringify(warn.mock.calls);
    for (const key of ["sk-or-test-key", "nvapi-test", "google-test"]) {
      expect(logged).not.toContain(key);
    }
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
