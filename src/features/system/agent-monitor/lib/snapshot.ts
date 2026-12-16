import { z } from "zod";

/**
 * What the agent tower's `/monitor/api` returns (tools/agent-tower/tower/monitor.py).
 * Parsed leniently: unknown fields are kept out, missing optional ones stay empty,
 * so a newer tower never breaks the page.
 */
const layerSchema = z.object({ layer: z.string() }).catchall(z.unknown());

const requestSchema = z.object({
  id: z.string(),
  seq: z.number().int().catch(0),
  started_at: z.string().catch(""),
  status: z.string().catch("done"),
  now: z.string().nullish(),
  ms: z.number().catch(0),
  role: z.string().nullish(),
  message: z.string().nullish(),
  reply: z.string().nullish(),
  action: z.string().nullish(),
  answered_by: z.string().nullish(),
  stopped_at: z.string().nullish(),
  model_calls: z.number().nullish(),
  evals: z.string().nullish(),
  error: z.string().nullish(),
  layers: z.array(layerSchema).catch([]),
});

const statsSchema = z.object({
  requests_today: z.number().catch(0),
  model_calls_today: z.number().catch(0),
  free_daily_limit: z.number().catch(1000),
  cache_hits_today: z.number().catch(0),
  blocked_today: z.number().catch(0),
  evals_failed_today: z.number().catch(0),
  avg_ms_today: z.number().catch(0),
});

export const towerSnapshotSchema = z.object({
  live: z.array(requestSchema).catch([]),
  done: z.array(requestSchema).catch([]),
  stats: statsSchema,
  server_time: z.string().catch(""),
});

export type TowerLayer = z.infer<typeof layerSchema>;
export type TowerRequest = z.infer<typeof requestSchema>;
export type TowerStats = z.infer<typeof statsSchema>;
export type TowerSnapshot = z.infer<typeof towerSnapshotSchema>;

/** How many finished requests the page shows, newest first. */
export const RECENT_LIMIT = 50;

/** Newest first, capped, so the page payload stays small however long the tower runs. */
export function recentFirst(
  done: readonly TowerRequest[],
  limit = RECENT_LIMIT,
): TowerRequest[] {
  return [...done].sort((a, b) => b.seq - a.seq).slice(0, limit);
}

/** Share of the free daily model-call limit used today, 0-100. */
export function limitUsedPercent(stats: TowerStats): number {
  if (stats.free_daily_limit <= 0) return 0;
  return Math.min(
    100,
    Math.round((stats.model_calls_today / stats.free_daily_limit) * 100),
  );
}
