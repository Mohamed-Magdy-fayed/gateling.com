import "server-only";

import { createHash, randomBytes } from "node:crypto";

import type { TowerConfig } from "@/features/system/agent/server/tower-config";

/** Old keys keep working this long, so a request in flight or a failed save can't lock the site out. */
export const ROTATION_GRACE_SECONDS = 600;
const TIMEOUT_MS = 10_000;

export type RotationResult =
  | { state: "rotated"; rotatedAt: string }
  | { state: "not_configured" }
  | {
      state: "failed";
      reason:
        | "unreachable"
        | "timeout"
        | "forbidden"
        | "rejected"
        | "save_failed";
    };

type RotateDeps = {
  config: TowerConfig | null;
  save: (keys: { siteKey: string; adminKey: string }) => Promise<void>;
  fetchImpl?: typeof fetch;
  newKey?: () => string;
  now?: () => Date;
};

const sha256 = (value: string) =>
  createHash("sha256").update(value).digest("hex");

/** 32 random bytes, URL-safe: about 256 bits, far past guessing. */
export const generateTowerKey = () => randomBytes(32).toString("base64url");

/**
 * Replaces both tower keys. The tower gets only their SHA-256 hashes (it
 * checks keys, never sends them), then the site stores the new keys
 * encrypted. The current admin key authorises the change. Nobody sees the
 * new keys, so a scheduled job can call this through the ops MCP server.
 */
export async function rotateTowerKeys(
  deps: RotateDeps,
): Promise<RotationResult> {
  const { config } = deps;
  if (!config?.adminKey) return { state: "not_configured" };
  const newKey = deps.newKey ?? generateTowerKey;
  const keys = { siteKey: newKey(), adminKey: newKey() };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await (deps.fetchImpl ?? fetch)(
      `${config.url}/v1/tower/keys`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${config.adminKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          site_sha256: sha256(keys.siteKey),
          admin_sha256: sha256(keys.adminKey),
          grace_seconds: ROTATION_GRACE_SECONDS,
        }),
        cache: "no-store",
        signal: controller.signal,
      },
    );
    if (response.status === 401 || response.status === 403) {
      return { state: "failed", reason: "forbidden" };
    }
    if (!response.ok) return { state: "failed", reason: "rejected" };
  } catch {
    return {
      state: "failed",
      reason: controller.signal.aborted ? "timeout" : "unreachable",
    };
  } finally {
    clearTimeout(timer);
  }

  try {
    await deps.save(keys);
  } catch (error) {
    // The tower still takes the old keys for the grace period; rotating
    // again within it (with the old admin key) recovers.
    console.error(
      "[agent-monitor] tower accepted new keys but saving failed",
      error,
    );
    return { state: "failed", reason: "save_failed" };
  }
  console.info("[agent-monitor] tower keys rotated");
  return {
    state: "rotated",
    rotatedAt: (deps.now?.() ?? new Date()).toISOString(),
  };
}
