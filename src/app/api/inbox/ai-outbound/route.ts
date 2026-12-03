import crypto from "node:crypto";
import { z } from "zod";

import { env } from "@/env/server";
import { recordAiOutbound } from "@/features/system/inbox/server/service";

/**
 * Hermes sends its WhatsApp replies itself, and Meta does not echo messages an
 * API number sends. Hermes therefore reports each reply here so the admin
 * inbox shows both sides. Bearer-token only; records, never sends.
 */
const bodySchema = z.object({
  waId: z.string().regex(/^\d{6,20}$/),
  body: z.string().min(1).max(4096),
  waMessageId: z.string().max(191).optional(),
});

function tokenMatches(header: string | null, expected: string): boolean {
  const received = header?.startsWith("Bearer ") ? header.slice(7) : "";
  const a = Buffer.from(received);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export async function POST(request: Request): Promise<Response> {
  const token = env.HERMES_WEB_CHAT_TOKEN;
  if (!token) return new Response(null, { status: 503 });
  if (!tokenMatches(request.headers.get("authorization"), token))
    return new Response(null, { status: 401 });

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return new Response(null, { status: 400 });

  const recorded = await recordAiOutbound(parsed.data);
  return Response.json({ recorded });
}
