import "server-only";

import { z } from "zod";

import { env } from "@/env/server";

/**
 * A plain `fetch` client for OpenRouter's OpenAI-compatible chat endpoint.
 * No SDK: one request shape, one response field we read.
 *
 * Logging rule: never the API key, never message text. Only the model, the
 * status and lengths.
 */

export const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
/** Same free model the owner's personal Hermes uses. */
export const DEFAULT_OPENROUTER_MODEL = "nvidia/nemotron-3.5-lightning:free";

/** Only free models may run: an id ending in ":free" or the free router. */
export function isFreeModel(model: string): boolean {
  return model.endsWith(":free") || model === "openrouter/free";
}
export const OPENROUTER_TIMEOUT_MS = 20_000;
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
  /** Injected in tests; defaults to the global `fetch`. */
  fetchImpl?: typeof fetch;
  /** Injected in tests so retries do not wait. */
  retryDelayMs?: number;
  timeoutMs?: number;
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
        // (finish "length"). A chat reply needs no reasoning: turn it off.
        reasoning: { enabled: false },
      }),
      signal: controller.signal,
    });
    const body: unknown = await response.json().catch(() => null);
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

/**
 * One chat completion. Retries once, after a short pause, on HTTP 429 or 5xx
 * (including a 200 whose body carries such an error code). Timeouts and
 * network errors are not retried: they already used the time budget.
 */
export async function chatCompletion(
  options: ChatOptions,
): Promise<ChatCompletion> {
  const apiKey = env.OPENROUTER_API_KEY;
  if (!apiKey) {
    throw new OpenRouterError(
      "not_configured",
      "OPENROUTER_API_KEY is not set.",
    );
  }
  const configured = env.OPENROUTER_MODEL ?? DEFAULT_OPENROUTER_MODEL;
  if (!isFreeModel(configured)) {
    console.warn("[agent] OPENROUTER_MODEL is not a free model; using the default");
  }
  const model = isFreeModel(configured) ? configured : DEFAULT_OPENROUTER_MODEL;
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? OPENROUTER_TIMEOUT_MS;

  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const { status, body } = await requestOnce(
      fetchImpl,
      apiKey,
      model,
      options.messages,
      timeoutMs,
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
      if (attempt === 1 && isRetryable(failedStatus)) {
        console.warn(`[agent] openrouter ${failedStatus}, retrying once`);
        await sleep(options.retryDelayMs ?? RETRY_DELAY_MS);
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
      const routed = parsed.success ? (parsed.data.model ?? "unknown") : "unknown";
      console.warn(
        `[agent] openrouter empty content (model ${routed}, finish ${finish}, attempt ${attempt})`,
      );
      // Another free model may answer; retry once like a 5xx.
      if (attempt === 1) continue;
      throw new OpenRouterError("empty", "OpenRouter returned no content.");
    }
    return {
      content,
      model: parsed.success ? (parsed.data.model ?? null) : null,
      attempts: attempt,
    };
  }
  // Unreachable: the loop returns or throws on its second pass.
  throw new OpenRouterError("http", "OpenRouter request failed.");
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
