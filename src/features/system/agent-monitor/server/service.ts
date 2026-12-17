import {
  recentFirst,
  type TowerSnapshot,
  towerSnapshotSchema,
} from "../lib/snapshot";

export const MONITOR_TIMEOUT_MS = 8_000;

export type MonitorResult =
  | { state: "not_configured" }
  | {
      state: "offline";
      reason: "unreachable" | "timeout" | "forbidden" | "bad_response";
    }
  | { state: "ok"; snapshot: TowerSnapshot };

/**
 * Reads the tower's live monitor data from the owner's PC. The tower holds the
 * data (masked messages only); the site just shows it, so nothing is stored here.
 */
export async function getTowerSnapshot(options: {
  url: string | undefined;
  adminKey: string | undefined;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}): Promise<MonitorResult> {
  const { url, adminKey } = options;
  if (!url || !adminKey) return { state: "not_configured" };

  const fetchImpl = options.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(),
    options.timeoutMs ?? MONITOR_TIMEOUT_MS,
  );
  try {
    const response = await fetchImpl(`${url.replace(/\/+$/, "")}/monitor/api`, {
      headers: { Authorization: `Bearer ${adminKey}` },
      cache: "no-store",
      signal: controller.signal,
    });
    if (response.status === 401 || response.status === 403) {
      return { state: "offline", reason: "forbidden" };
    }
    if (!response.ok) return { state: "offline", reason: "unreachable" };

    const parsed = towerSnapshotSchema.safeParse(await response.json());
    if (!parsed.success) return { state: "offline", reason: "bad_response" };

    return {
      state: "ok",
      snapshot: { ...parsed.data, done: recentFirst(parsed.data.done) },
    };
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      return { state: "offline", reason: "timeout" };
    }
    if (error instanceof SyntaxError) {
      return { state: "offline", reason: "bad_response" };
    }
    return { state: "offline", reason: "unreachable" };
  } finally {
    clearTimeout(timer);
  }
}
