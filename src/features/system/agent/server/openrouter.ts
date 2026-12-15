import "server-only";

import { z } from "zod";

import { env } from "@/env/server";

/**
 * A plain `fetch` client for the customer agent's model chain. Every provider
 * speaks the OpenAI-compatible chat endpoint, so one request shape and one
 * response field cover them all. No SDK.
 *
 * The chain is the one Hermes (the owner's local agent) uses, set up on
 * 2026-12-14: a free OpenRouter primary, then free OpenRouter, NVIDIA NIM and
 * Google Gemini models in order. Hermes's last step, a paid OpenRouter model,
 * is left out on purpose: this agent only runs free models. A step whose
 * provider key is not set is skipped.
 *
 * Logging rule: never an API key, never message text. Only the provider, the
 * model, the status and lengths.
 */

export type ModelProvider = "openrouter" | "nvidia" | "gemini";
export type ModelStep = { provider: ModelProvider; model: string };

export const PROVIDER_URLS: Record<ModelProvider, string> = {
  openrouter: "https://openrouter.ai/api/v1/chat/completions",
  nvidia: "https://integrate.api.nvidia.com/v1/chat/completions",
  gemini:
    "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
};
export const OPENROUTER_URL = PROVIDER_URLS.openrouter;

/**
 * Primary model, the same as Hermes's. Earlier history: Lightning ignored
 * customers' corrections, so super-vl replaced it; both are now superseded by
 * the Hermes chain.
 */
export const DEFAULT_OPENROUTER_MODEL = "meta/muse-ember-1.1:free";

/** Tried in order, one attempt each, when the primary fails. */
export const FALLBACK_CHAIN: readonly ModelStep[] = [
  { provider: "openrouter", model: "nvidia/nemotron-3-ultra-550b-a55b:free" },
  { provider: "nvidia", model: "moonshotai/kimi-k3.1-pro" },
  { provider: "nvidia", model: "stepfun-ai/step-5-preview" },
  { provider: "nvidia", model: "minimaxai/minimax-m3.1-flash" },
  { provider: "gemini", model: "gemini-3.8-flash" },
];
/** The first fallback, kept as a name for logs and tests. */
export const FALLBACK_OPENROUTER_MODEL = FALLBACK_CHAIN[0].model;

/** Only free OpenRouter models may run: an id ending in ":free" or the free router. */
export function isFreeModel(model: string): boolean {
  return model.endsWith(":free") || model === "openrouter/free";
}
export const OPENROUTER_TIMEOUT_MS = 20_000;
/**
 * The whole chain, retries included, stays inside this budget so one turn
 * cannot hold the Inngest step for minutes. A step that would get less than
 * `MIN_STEP_MS` is not started.
 */
export const CHAIN_BUDGET_MS = 60_000;
const MIN_STEP_MS = 3_000;
const RETRY_DELAY_MS = 800;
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

/** A failed model call, from any provider in the chain. */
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
  /** HTTP requests made across the whole chain: 2 when the first was retried. */
  attempts: number;
};

type ChatOptions = {
  messages: ChatMessage[];
  /** Injected in tests; defaults to the global `fetch`. */
  fetchImpl?: typeof fetch;
  /** Injected in tests so retries do not wait. */
  retryDelayMs?: number;
  /** Per-request timeout. */
  timeoutMs?: number;
  /** Whole-chain budget; injected in tests. */
  budgetMs?: number;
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
    .object({ code: z.union([z.number(), z.string()]).optional() })
    .passthrough()
    .optional(),
});

const isRetryable = (status: number) => status === 429 || status >= 500;
/** A key the provider refuses: no other model on that provider will work. */
const isKeyRefused = (status: number) => status === 401 || status === 403;
const sleep = (ms: number) =>
  ms > 0 ? new Promise<void>((resolve) => setTimeout(resolve, ms)) : undefined;

function providerKey(provider: ModelProvider): string | undefined {
  switch (provider) {
    case "openrouter":
      return env.OPENROUTER_API_KEY;
    case "nvidia":
      return env.NVIDIA_API_KEY;
    case "gemini":
      return env.GOOGLE_API_KEY;
  }
}

/**
 * The steps this deployment can run: the primary (OPENROUTER_MODEL when it is
 * free, else the default), then the fallbacks, without steps whose provider
 * key is unset and without a repeat of the primary.
 */
export function buildModelChain(): ModelStep[] {
  const configured = env.OPENROUTER_MODEL ?? DEFAULT_OPENROUTER_MODEL;
  if (!isFreeModel(configured)) {
    console.warn(
      "[agent] OPENROUTER_MODEL is not a free model; using the default",
    );
  }
  const primary: ModelStep = {
    provider: "openrouter",
    model: isFreeModel(configured) ? configured : DEFAULT_OPENROUTER_MODEL,
  };
  const steps = [
    primary,
    ...FALLBACK_CHAIN.filter(
      (step) =>
        !(step.provider === primary.provider && step.model === primary.model),
    ),
  ];
  return steps.filter((step) => Boolean(providerKey(step.provider)));
}

function requestBody(step: ModelStep, messages: ChatMessage[]) {
  const base = {
    model: step.model,
    messages,
    temperature: 0.4,
    max_tokens: MAX_TOKENS,
  };
  if (step.provider !== "openrouter") return base;
  return {
    ...base,
    response_format: { type: "json_object" },
    // Reasoning models (Nemotron included) spend the whole token budget
    // thinking even at effort "low" and return empty content
    // (finish "length"). A chat reply needs no reasoning: turn it off.
    reasoning: { enabled: false },
  };
}

function requestHeaders(step: ModelStep, apiKey: string) {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${apiKey}`,
    "Content-Type": "application/json",
  };
  if (step.provider === "openrouter") {
    headers["HTTP-Referer"] = env.BASE_URL;
    headers["X-Title"] = "Gateling";
  }
  return headers;
}

async function requestOnce(
  fetchImpl: typeof fetch,
  step: ModelStep,
  apiKey: string,
  messages: ChatMessage[],
  timeoutMs: number,
): Promise<{ status: number; body: unknown }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(PROVIDER_URLS[step.provider], {
      method: "POST",
      headers: requestHeaders(step, apiKey),
      body: JSON.stringify(requestBody(step, messages)),
      signal: controller.signal,
    });
    const body: unknown = await response.json().catch(() => null);
    return { status: response.status, body };
  } catch (error) {
    if (controller.signal.aborted) {
      throw new OpenRouterError(
        "timeout",
        `${step.provider} request timed out.`,
      );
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
  messages: ChatMessage[];
  timeoutMs: number;
  retryDelayMs: number;
  deadline: number;
  /** HTTP requests made so far, across the whole chain. */
  requests: number;
};

const remaining = (ctx: Requester) => ctx.deadline - Date.now();

/**
 * Runs one step: up to `maxAttempts` requests, retrying after a short pause
 * on HTTP 429 or 5xx (including a 200 whose body carries such an error code)
 * and on empty content. Timeouts and network errors are not retried here:
 * they already used the time budget.
 */
async function runStep(
  ctx: Requester,
  step: ModelStep,
  apiKey: string,
  maxAttempts: number,
): Promise<ChatCompletion> {
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    ctx.requests += 1;
    const { status, body } = await requestOnce(
      ctx.fetchImpl,
      step,
      apiKey,
      ctx.messages,
      Math.min(ctx.timeoutMs, Math.max(remaining(ctx), 1)),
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
    const canRetry =
      attempt < maxAttempts && remaining(ctx) >= MIN_STEP_MS + ctx.retryDelayMs;

    if (failedStatus !== null) {
      if (canRetry && isRetryable(failedStatus)) {
        console.warn(
          `[agent] ${step.provider} ${failedStatus}, retrying once`,
        );
        await sleep(ctx.retryDelayMs);
        continue;
      }
      throw new OpenRouterError(
        "http",
        `${step.provider} answered ${failedStatus}.`,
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
        `[agent] ${step.provider} empty content (model ${routed}, finish ${finish}, attempt ${attempt})`,
      );
      if (canRetry) continue;
      throw new OpenRouterError("empty", `${step.provider} returned no content.`);
    }
    return {
      content,
      model: parsed.success ? (parsed.data.model ?? step.model) : step.model,
      attempts: ctx.requests,
    };
  }
  // Unreachable: the loop returns or throws on its last pass.
  throw new OpenRouterError("http", `${step.provider} request failed.`);
}

const describeFailure = (error: OpenRouterError) =>
  error.code === "http" ? `http ${error.status ?? "error"}` : error.code;

/**
 * One chat completion from the model chain. The primary gets two attempts
 * (retried on 429/5xx or empty content); every later step gets one. Any
 * failure moves on to the next step, except that a refused key (401/403)
 * also skips that provider's remaining steps. The chain stops when the time
 * budget runs out, and the last error is thrown. `model` in the result is
 * the model that actually answered.
 */
export async function chatCompletion(
  options: ChatOptions,
): Promise<ChatCompletion> {
  const chain = buildModelChain();
  if (chain.length === 0) {
    throw new OpenRouterError(
      "not_configured",
      "No model provider key is set.",
    );
  }
  const ctx: Requester = {
    fetchImpl: options.fetchImpl ?? fetch,
    messages: options.messages,
    timeoutMs: options.timeoutMs ?? OPENROUTER_TIMEOUT_MS,
    retryDelayMs: options.retryDelayMs ?? RETRY_DELAY_MS,
    deadline: Date.now() + (options.budgetMs ?? CHAIN_BUDGET_MS),
    requests: 0,
  };

  const refused = new Set<ModelProvider>();
  let lastError: OpenRouterError | undefined;
  for (const [index, step] of chain.entries()) {
    const apiKey = providerKey(step.provider);
    if (!apiKey || refused.has(step.provider)) continue;
    if (index > 0) {
      if (remaining(ctx) < MIN_STEP_MS) break;
      console.warn(
        `[agent] model fallback to ${step.provider}/${step.model} (${lastError ? describeFailure(lastError) : "skipped"})`,
      );
    }
    try {
      return await runStep(ctx, step, apiKey, index === 0 ? 2 : 1);
    } catch (error) {
      if (!(error instanceof OpenRouterError)) throw error;
      lastError = error;
      if (error.code === "http" && isKeyRefused(error.status ?? 0)) {
        refused.add(step.provider);
      }
    }
  }
  throw (
    lastError ??
    new OpenRouterError("not_configured", "No model provider key is usable.")
  );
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
