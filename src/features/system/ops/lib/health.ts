/**
 * Pure rules for "is this source and its services healthy right now". The
 * dashboard and the MCP server both read through here, so the owner and an
 * agent always get the same verdict. A pushing source cannot say "I am dead",
 * so silence is judged here, at read time.
 */

export const DEFAULT_STALE_AFTER_SECONDS = 300;
/** A job is "late" once it is this many intervals overdue (plus the grace). */
const LATE_AFTER_INTERVALS = 2;
const LATE_GRACE_SECONDS = 60;

export type SourceFreshness = "fresh" | "stale" | "never";

export function sourceFreshness(
  lastReportAt: Date | null,
  staleAfterSeconds: number,
  now: Date,
): SourceFreshness {
  if (!lastReportAt) return "never";
  const ageSeconds = (now.getTime() - lastReportAt.getTime()) / 1000;
  return ageSeconds > staleAfterSeconds ? "stale" : "fresh";
}

export type ServiceState = "up" | "degraded" | "down" | "late" | "unknown";

type ServiceFacts = {
  status: "up" | "degraded" | "down";
  lastRunAt: Date | null;
  intervalSeconds: number | null;
};

/**
 * What to show for a service. When the source went silent, the last status is
 * old news, so it is "unknown" rather than a comforting green.
 */
export function serviceState(
  service: ServiceFacts,
  freshness: SourceFreshness,
  now: Date,
): ServiceState {
  if (freshness !== "fresh") return "unknown";
  if (service.status === "down") return "down";
  if (isOverdue(service, now)) return "late";
  return service.status;
}

function isOverdue(service: ServiceFacts, now: Date): boolean {
  if (!service.intervalSeconds || !service.lastRunAt) return false;
  const allowed =
    service.intervalSeconds * LATE_AFTER_INTERVALS + LATE_GRACE_SECONDS;
  return (now.getTime() - service.lastRunAt.getTime()) / 1000 > allowed;
}

export type OverallState = "ok" | "attention" | "critical" | "stale" | "empty";

export function overallState(
  freshness: SourceFreshness,
  states: readonly ServiceState[],
): OverallState {
  if (freshness === "never") return "empty";
  if (freshness === "stale") return "stale";
  if (states.includes("down")) return "critical";
  if (states.some((s) => s === "degraded" || s === "late")) return "attention";
  return "ok";
}
