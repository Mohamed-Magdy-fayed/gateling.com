import { NextResponse } from "next/server";

import { db } from "@/drizzle";
import {
  ApiKeyAuthError,
  resolveApiKeyRequest,
} from "@/features/system/api-keys/server/auth";
import {
  MAX_REPORT_BYTES,
  reportSchema,
} from "@/features/system/ops/lib/report-schema";
import {
  ingestReport,
  OpsIngestError,
} from "@/features/system/ops/server/service";

/**
 * `POST /api/ops/report` — a monitored machine (the owner's PC) pushes its
 * status here every minute or so. See docs/ops-mcp.md for the body.
 *
 * Auth: `Authorization: Bearer <gl_live_… key>` created on /settings with the
 * "Ops report" scope (`ops_ingest`), which can push and read nothing. The
 * per-key rate limit and the failed-attempt limit come from the API-key layer.
 */
const json = (body: Record<string, unknown>, status: number) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(request: Request): Promise<Response> {
  let keyName: string;
  let keyId: string;
  try {
    const actor = await resolveApiKeyRequest(request, "ops_ingest");
    keyName = actor.keyName;
    keyId = actor.keyId;
  } catch (error) {
    if (error instanceof ApiKeyAuthError) {
      return json(
        {
          error:
            error.status === 429
              ? "rate_limited"
              : error.status === 403
                ? "forbidden"
                : "unauthorized",
        },
        error.status,
      );
    }
    console.error("[api/ops/report] auth failed", error);
    return json({ error: "internal_error" }, 500);
  }

  // Cheap refusal before reading the body; the length check below is the real bound.
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > MAX_REPORT_BYTES) return json({ error: "too_large" }, 413);
  const raw = await request.text();
  if (raw.length > MAX_REPORT_BYTES) return json({ error: "too_large" }, 413);
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return json({ error: "invalid_json" }, 400);
  }

  const parsed = reportSchema.safeParse(body);
  if (!parsed.success) {
    return json(
      {
        error: "invalid",
        issues: parsed.error.issues.slice(0, 10).map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      },
      400,
    );
  }

  try {
    const result = await ingestReport(
      db,
      parsed.data,
      keyName,
      new Date(),
      keyId,
    );
    return json({ ok: true, ...result }, 200);
  } catch (error) {
    if (error instanceof OpsIngestError) {
      const status = error.code === "forbidden" ? 403 : 429;
      return json({ error: error.code, message: error.message }, status);
    }
    // Message only: a driver error can echo the report's text.
    console.error(
      "[api/ops/report] ingest failed",
      error instanceof Error ? error.message : "unknown",
    );
    return json({ error: "internal_error" }, 500);
  }
}
