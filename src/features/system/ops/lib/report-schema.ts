import { z } from "zod";

/**
 * The status report a source pushes (POST /api/ops/report, or the
 * `report_status` MCP tool). Everything is bounded: a report can be sent from
 * a machine that is misbehaving, so the server never trusts its size.
 * Never put tokens or customer phone numbers in a report; see docs/ops-mcp.md.
 */
/**
 * Reports must carry counts and statuses only. Text that looks like a
 * credential or a phone number is refused rather than stored for 90 days.
 */
const SECRET_PATTERNS = [
  /gl_live_/i,
  /\bbearer\s+\S{8,}/i,
  /\beyJ[\w-]{8,}\.[\w-]{8,}/,
  /\b(?:sk|pk|ghp|xox[bp]|EAA)[-_A-Za-z0-9]{16,}/,
  /\+?\d[\d\s-]{9,}\d/,
];
const noSecrets = (value: string) =>
  !SECRET_PATTERNS.some((pattern) => pattern.test(value));
const NO_SECRETS_MESSAGE =
  "looks like a secret or a phone number; send counts and statuses only";

const slug = z
  .string()
  .regex(/^[a-z0-9][a-z0-9_-]{0,62}$/, "lowercase letters, digits, - and _");

const shortText = (max: number) =>
  z.string().trim().min(1).max(max).refine(noSecrets, NO_SECRETS_MESSAGE);

const serviceSchema = z.object({
  key: slug,
  name: shortText(120),
  kind: z
    .string()
    .trim()
    .regex(/^[a-z][a-z0-9_-]{0,31}$/)
    .default("service"),
  status: z.enum(["up", "degraded", "down"]),
  detail: z
    .string()
    .trim()
    .max(300)
    .refine(noSecrets, NO_SECRETS_MESSAGE)
    .optional(),
  lastRunAt: z.iso.datetime({ offset: true }).optional(),
  lastRunOk: z.boolean().optional(),
  intervalSeconds: z.number().int().min(10).max(86_400).optional(),
  meta: z
    .record(
      z.string().max(40),
      z.union([
        z.string().max(200).refine(noSecrets, NO_SECRETS_MESSAGE),
        z.number(),
        z.boolean(),
        z.null(),
      ]),
    )
    .refine((meta) => Object.keys(meta).length <= 20, "at most 20 keys")
    .optional(),
});

const metricKey = z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,48}$/);

export const reportSchema = z.object({
  source: z.object({ slug, name: shortText(120).optional() }),
  /** The reporter's clock; clamped to "now" if it claims the future. */
  reportedAt: z.iso.datetime({ offset: true }).optional(),
  services: z.array(serviceSchema).max(50).default([]),
  metrics: z
    .record(metricKey, z.number().finite())
    .refine((m) => Object.keys(m).length <= 50, "at most 50 metrics")
    .default({}),
  templates: z
    .array(z.object({ name: shortText(120), status: shortText(40) }))
    .max(20)
    .default([]),
  events: z
    .array(
      z.object({
        level: z.enum(["info", "warn", "error"]),
        message: shortText(500),
        serviceKey: slug.optional(),
      }),
    )
    .max(20)
    .default([]),
});

export type ReportInput = z.infer<typeof reportSchema>;

/** Hard cap on the raw body, checked before parsing. */
export const MAX_REPORT_BYTES = 64_000;

/**
 * Machine-written text ends up in the dashboard and in an AI agent's context:
 * flatten control characters (NUL breaks Postgres), bidi overrides and
 * newlines so a report cannot fake a line break or reorder what is shown.
 */
// biome-ignore lint/suspicious/noControlCharactersInRegex: stripping control characters is the point
const UNSAFE_CHARS =
  /[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]+/g;
export const cleanText = (value: string) =>
  value.replace(UNSAFE_CHARS, " ").replace(/\s+/g, " ").trim();

export function sanitizeReport(report: ReportInput): ReportInput {
  return {
    ...report,
    source: {
      slug: report.source.slug,
      name: report.source.name ? cleanText(report.source.name) : undefined,
    },
    services: report.services.map((s) => ({
      ...s,
      name: cleanText(s.name),
      detail: s.detail ? cleanText(s.detail) : undefined,
      meta: s.meta
        ? Object.fromEntries(
            Object.entries(s.meta).map(([k, v]) => [
              cleanText(k),
              typeof v === "string" ? cleanText(v) : v,
            ]),
          )
        : undefined,
    })),
    templates: report.templates.map((t) => ({
      name: cleanText(t.name),
      status: cleanText(t.status),
    })),
    events: report.events.map((e) => ({ ...e, message: cleanText(e.message) })),
  };
}
