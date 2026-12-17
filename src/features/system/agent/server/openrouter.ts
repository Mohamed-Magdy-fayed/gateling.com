import "server-only";

import { z } from "zod";

import { env } from "@/env/server";

import { getTowerConfig } from "./tower-config";

/**
 * A plain `fetch` client for OpenRouter's OpenAI-compatible chat endpoint.
 * No SDK: one request shape, one response field we read.
 *
 * Logging rule: never the API key, never message text. Only the model, the
 * status and lengths.
 */

export const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
/**
 * Primary model. Muse Ember was dropped for the site on 2026-12-15 (it refused
 * requests with reasoning off and ran past the limit with it on). Nemotron
 * Ultra went first after that, but on 2026-12-15/16 it ran past its limit on
 * every PC test call (25 s) and the live replies took about 17 s (Ultra's
 * 12 s limit, then Super VL). Super VL answered every time, so it goes first.
 */
export const DEFAULT_OPENROUTER_MODEL = "nvidia/nemotron-3.5-super-vl:free";
/**
 * One attempt on this model when the primary fails in a retryable way or
 * refuses the request. Known to accept this client's request (JSON format,
 * reasoning off), just slow on the free tier.
 */
export const FALLBACK_OPENROUTER_MODEL = "nvidia/nemotron-3-ultra-550b-a55b:free";

/** Only free models may run: an id ending in ":free" or the free router. */
export function isFreeModel(model: string): boolean {
  return model.endsWith(":free") || model === "openrouter/free";
}
/**
 * Per request. Short on purpose: a healthy free model answers in about 3-5 s,
 * so a request still open at 12 s is better handed to the next model.
 */
export const OPENROUTER_TIMEOUT_MS = 12_000;
/**
 * The fallback and the paid step get longer: they are the last chance, and a
 * 2026-12-15 test saw Nemotron Ultra take up to 21 s on one of three calls
 * (it is the fallback now, so it gets this longer limit).
 */
export const FALLBACK_TIMEOUT_MS = 20_000;
const RETRY_DELAY_MS = 800;
/** Keep at 2000 or more: Muse Ember spends hundreds of tokens thinking first. */
const MAX_TOKENS = 2000;

export type ChatMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

export type OpenRouterErrorCode =
  | "not_configured"
  | "timeout"
  | "network"
  | "http"
  | "empty";

export class OpenRouterError extends Error {
  constructor(
    readonly code: OpenRouterErrorCode,
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "OpenRouterError";
  }
}

export type ChatCompletion = {
  content: string;
  /** The model that actually answered (the free router picks one). */
  model: string | null;
  /** HTTP requests made: 2 when the first one was retried. */
  attempts: number;
};

type ChatOptions = {
  messages: ChatMessage[];
  /** Who is talking (the conversation id); the tower uses it for per-sender limits. */
  senderId?: string;
  /** Injected in tests; defaults to the global `fetch`. */
  fetchImpl?: typeof fetch;
  /** Injected in tests so retries do not wait. */
  retryDelayMs?: number;
  timeoutMs?: number;
  /** For the fallback and paid steps; defaults to `FALLBACK_TIMEOUT_MS`. */
  fallbackTimeoutMs?: number;
};

const responseSchema = z.object({
  model: z.string().optional(),
  choices: z
    .array(
      z.object({
        message: z.object({ content: z.string().nullable().optional() }),
        finish_reason: z.string().nullable().optional(),
      }),
    )
    .optional(),
  // OpenRouter reports some upstream failures as a 200 with an error body.
  error: z
    .object({
      code: z.union([z.number(), z.string()]).optional(),
      message: z.string().optional(),
    })
    .passthrough()
    .optional(),
});

/**
 * Muse Ember thinks before it answers and refused every request with
 * reasoning turned off (400 on the live site, 2026-12-15), so it keeps its
 * thinking; the 2000-token `MAX_TOKENS` leaves room for it.
 */
export const mustThink = (model: string) => model.startsWith("meta/muse-ember");

const isRetryable = (status: number) => status === 429 || status >= 500;
/**
 * A refusal about this model or this request shape (bad request, no endpoint
 * for these parameters, unprocessable). Not worth a retry on the same model,
 * but another model may take it.
 */
const isModelSpecific = (status: number) =>
  status === 400 || status === 404 || status === 422;
const sleep = (ms: number) =>
  ms > 0 ? new Promise<void>((resolve) => setTimeout(resolve, ms)) : undefined;

async function requestOnce(
  fetchImpl: typeof fetch,
  apiKey: string,
  model: string,
  messages: ChatMessage[],
  timeoutMs: number,
): Promise<{ status: number; body: unknown }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(OPENROUTER_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "HTTP-Referer": env.BASE_URL,
        "X-Title": "Gateling",
      },
      body: JSON.stringify({
        model,
        messages,
        response_format: { type: "json_object" },
        temperature: 0.4,
        max_tokens: MAX_TOKENS,
        // Reasoning models (Nemotron included) spend the whole token budget
        // thinking even at effort "low" and return empty content
        // (finish "length"). A chat reply needs no reasoning: turn it off,
        // except for models that must think first and refuse it (400).
        ...(mustThink(model) ? {} : { reasoning: { enabled: false } }),
      }),
      signal: controller.signal,
    });
    const body: unknown = await response.json().catch(() => null);
    // The limit can run out while the body is still coming (OpenRouter sends
    // its headers early): that is a timeout, not an empty answer.
    if (body === null && controller.signal.aborted) {
      throw new OpenRouterError("timeout", "OpenRouter request timed out.");
    }
    return { status: response.status, body };
  } catch (error) {
    if (controller.signal.aborted) {
      throw new OpenRouterError("timeout", "OpenRouter request timed out.");
    }
    throw new OpenRouterError(
      "network",
      error instanceof Error ? error.message : "Network error.",
    );
  } finally {
    clearTimeout(timer);
  }
}

type Requester = {
  fetchImpl: typeof fetch;
  apiKey: string;
  messages: ChatMessage[];
  timeoutMs: number;
  fallbackTimeoutMs: number;
  retryDelayMs: number;
  /** HTTP requests made so far, across the primary and the fallback. */
  requests: number;
};

/**
 * Runs one model: up to `maxAttempts` requests, retrying after a short pause
 * on HTTP 429 or 5xx (including a 200 whose body carries such an error code)
 * and on empty content. Timeouts and network errors are not retried here:
 * they already used the time budget.
 */
async function runModel(
  ctx: Requester,
  model: string,
  maxAttempts: number,
): Promise<ChatCompletion> {
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    ctx.requests += 1;
    const { status, body } = await requestOnce(
      ctx.fetchImpl,
      ctx.apiKey,
      model,
      ctx.messages,
      ctx.timeoutMs,
    );
    const parsed = responseSchema.safeParse(body);
    const bodyCode = parsed.success ? parsed.data.error?.code : undefined;
    const bodyStatus =
      bodyCode !== undefined && Number.isInteger(Number(bodyCode))
        ? Number(bodyCode)
        : undefined;
    const failedStatus =
      status >= 400
        ? status
        : parsed.success && parsed.data.error
          ? (bodyStatus ?? 502)
          : null;

    if (failedStatus !== null) {
      // OpenRouter's own error text, never the customer's words.
      const detail = parsed.success ? parsed.data.error?.message : undefined;
      console.warn(
        `[agent] openrouter ${model} answered ${failedStatus}${
          detail ? `: ${detail.slice(0, 200)}` : ""
        }`,
      );
      if (attempt < maxAttempts && isRetryable(failedStatus)) {
        console.warn(`[agent] openrouter ${failedStatus}, retrying once`);
        await sleep(ctx.retryDelayMs);
        continue;
      }
      throw new OpenRouterError(
        "http",
        `OpenRouter answered ${failedStatus}.`,
        failedStatus,
      );
    }

    const content = parsed.success
      ? parsed.data.choices?.[0]?.message.content?.trim()
      : undefined;
    if (!content) {
      const finish = parsed.success
        ? (parsed.data.choices?.[0]?.finish_reason ?? "none")
        : "unparsed";
      const routed = parsed.success
        ? (parsed.data.model ?? "unknown")
        : "unknown";
      console.warn(
        `[agent] openrouter empty content (model ${routed}, finish ${finish}, attempt ${attempt})`,
      );
      if (attempt < maxAttempts) continue;
      throw new OpenRouterError("empty", "OpenRouter returned no content.");
    }
    return {
      content,
      model: parsed.success ? (parsed.data.model ?? model) : model,
      attempts: ctx.requests,
    };
  }
  // Unreachable: the loop returns or throws on its last pass.
  throw new OpenRouterError("http", "OpenRouter request failed.");
}

/** Worth trying the fallback model: the primary may be busy or down. */
function isFallbackWorthy(error: unknown): error is OpenRouterError {
  if (!(error instanceof OpenRouterError)) return false;
  if (error.code === "http") {
    const status = error.status ?? 0;
    return isRetryable(status) || isModelSpecific(status);
  }
  return (
    error.code === "timeout" ||
    error.code === "network" ||
    error.code === "empty"
  );
}

/**
 * One chat completion on the primary model (retried once on 429/5xx or empty
 * content). When that still fails in a retryable way (429, 5xx, timeout,
 * network error, empty content), one single attempt is made on the fallback
 * model before the error is thrown. `model` in the result is the model that
 * actually answered.
 */
export async function chatCompletion(
  options: ChatOptions,
): Promise<ChatCompletion> {
  const tower = await getTowerConfig();
  if (tower) {
    try {
      return await towerCompletion(options, tower.url, tower.siteKey);
    } catch (error) {
      const code = error instanceof OpenRouterError ? reason(error) : "network";
      console.warn(`[agent] tower failed (${code}), using OpenRouter directly`);
    }
  }
  const apiKey = env.OPENROUTER_API_KEY;
  if (!apiKey) {
    throw new OpenRouterError(
      "not_configured",
      "OPENROUTER_API_KEY is not set.",
    );
  }
  const configured = env.OPENROUTER_MODEL ?? DEFAULT_OPENROUTER_MODEL;
  if (!isFreeModel(configured)) {
    console.warn(
      "[agent] OPENROUTER_MODEL is not a free model; using the default",
    );
  }
  const model = isFreeModel(configured) ? configured : DEFAULT_OPENROUTER_MODEL;
  const ctx: Requester = {
    fetchImpl: options.fetchImpl ?? fetch,
    apiKey,
    messages: options.messages,
    timeoutMs: options.timeoutMs ?? OPENROUTER_TIMEOUT_MS,
    fallbackTimeoutMs:
      options.fallbackTimeoutMs ?? options.timeoutMs ?? FALLBACK_TIMEOUT_MS,
    retryDelayMs: options.retryDelayMs ?? RETRY_DELAY_MS,
    requests: 0,
  };

  try {
    return await runFreeModels(ctx, model);
  } catch (error) {
    // The paid last step: off unless OPENROUTER_PAID_FALLBACK_MODEL is set.
    // It runs only when every free model failed in a retryable way, which
    // includes the free daily cap (429), so customers still get an answer.
    const paid = env.OPENROUTER_PAID_FALLBACK_MODEL;
    if (!paid || !isFallbackWorthy(error)) throw error;
    console.warn(
      `[agent] openrouter paid fallback to ${paid} (${reason(error)})`,
    );
    ctx.timeoutMs = ctx.fallbackTimeoutMs;
    return runModel(ctx, paid, 1);
  }
}

const reason = (error: OpenRouterError) =>
  error.code === "http" ? `http ${error.status ?? "error"}` : error.code;

async function runFreeModels(
  ctx: Requester,
  model: string,
): Promise<ChatCompletion> {
  // The configured model first (two attempts), then each later free step once.
  const chain = [model, FALLBACK_OPENROUTER_MODEL];
  const steps = chain.slice(chain.lastIndexOf(model));
  let lastError: unknown;
  for (const [index, step] of steps.entries()) {
    if (index > 0) {
      if (!isFallbackWorthy(lastError)) throw lastError;
      console.warn(
        `[agent] openrouter fallback to ${step} (${reason(lastError)})`,
      );
      // Same context, so `attempts` keeps counting every request.
      ctx.timeoutMs = ctx.fallbackTimeoutMs;
    }
    try {
      return await runModel(ctx, step, index === 0 ? 2 : 1);
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}

/** The tower runs several layers and may call tools, so it gets more time. */
export const TOWER_TIMEOUT_MS = 45_000;

/**
 * One completion through the agent tower (tools/agent-tower). The tower picks
 * the free model itself and answers in the same OpenAI format.
 */
export async function towerCompletion(
  options: ChatOptions,
  baseUrl: string,
  key: string,
): Promise<ChatCompletion> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(),
    options.timeoutMs ?? TOWER_TIMEOUT_MS,
  );
  try {
    const response = await fetchImpl(
      `${baseUrl.replace(/\/+$/, "")}/v1/chat/completions`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${key}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: "tower",
          messages: options.messages,
          user: options.senderId,
        }),
        signal: controller.signal,
      },
    );
    const body: unknown = await response.json().catch(() => null);
    if (response.status >= 400) {
      throw new OpenRouterError(
        "http",
        "Tower request failed.",
        response.status,
      );
    }
    const parsed = responseSchema.safeParse(body);
    const content = parsed.success
      ? parsed.data.choices?.[0]?.message.content?.trim()
      : undefined;
    if (!content) {
      throw new OpenRouterError("empty", "Tower returned no content.");
    }
    return {
      content,
      model: parsed.success ? (parsed.data.model ?? null) : null,
      attempts: 1,
    };
  } catch (error) {
    if (error instanceof OpenRouterError) throw error;
    if (controller.signal.aborted) {
      throw new OpenRouterError("timeout", "Tower request timed out.");
    }
    throw new OpenRouterError(
      "network",
      error instanceof Error ? error.message : "Network error.",
    );
  } finally {
    clearTimeout(timer);
  }
}

const FENCE = /^```(?:json)?\s*([\s\S]*?)\s*```$/i;

/**
 * Parses a model's JSON answer, tolerating a ```json fence and chatter
 * around the object. Returns `undefined` when no JSON object can be read.
 */
export function parseModelJson(content: string): unknown {
  const trimmed = content.trim();
  const unfenced = FENCE.exec(trimmed)?.[1] ?? trimmed;
  const candidates = [unfenced];
  const start = unfenced.indexOf("{");
  const end = unfenced.lastIndexOf("}");
  if (start !== -1 && end > start) {
    candidates.push(unfenced.slice(start, end + 1));
  }
  for (const candidate of candidates) {
    try {
      const value: unknown = JSON.parse(candidate);
      if (
        value !== null &&
        typeof value === "object" &&
        !Array.isArray(value)
      ) {
        return value;
      }
    } catch {
      // try the next candidate
    }
  }
  return undefined;
}
