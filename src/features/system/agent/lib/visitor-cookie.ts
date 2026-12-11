import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";

/**
 * The anonymous site-chat visitor id, kept in an httpOnly cookie as
 * `<id>.<signature>`. The signature is an HMAC of the id, so a visitor cannot
 * forge or guess another visitor's id (and so cannot read their thread).
 * A cookie that fails verification is treated as missing and gets a new id.
 */

export const VISITOR_COOKIE_NAME = "gl_visitor";
export const VISITOR_COOKIE_MAX_AGE_SECONDS = 365 * 24 * 60 * 60;

const KEY_LABEL = "gateling:site-chat-visitor:v1";
const ID_PATTERN = /^[0-9a-f]{32}$/;

/** A fresh random id: 32 hex characters (fits `inbox_conversations.visitorId`). */
export function newVisitorId(): string {
  return randomUUID().replaceAll("-", "");
}

/** Domain-separated so the same secret never signs anything else the same way. */
function signature(id: string, secret: string): string {
  const key = createHmac("sha256", secret).update(KEY_LABEL).digest();
  return createHmac("sha256", key).update(id).digest("base64url");
}

export function signVisitorId(id: string, secret: string): string {
  return `${id}.${signature(id, secret)}`;
}

/** The visitor id in a cookie value, or null when it is missing or tampered with. */
export function verifyVisitorCookie(
  value: string | undefined,
  secret: string,
): string | null {
  if (!value) return null;
  const dot = value.indexOf(".");
  if (dot === -1) return null;
  const id = value.slice(0, dot);
  if (!ID_PATTERN.test(id)) return null;
  const received = Buffer.from(value.slice(dot + 1));
  const expected = Buffer.from(signature(id, secret));
  if (received.length !== expected.length) return null;
  return timingSafeEqual(received, expected) ? id : null;
}
