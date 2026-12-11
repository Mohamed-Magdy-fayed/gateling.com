import "server-only";

import type { cookies } from "next/headers";

import { env } from "@/env/server";

import {
  newVisitorId,
  signVisitorId,
  VISITOR_COOKIE_MAX_AGE_SECONDS,
  VISITOR_COOKIE_NAME,
  verifyVisitorCookie,
} from "../lib/visitor-cookie";

type CookieStore = Awaited<ReturnType<typeof cookies>>;

/** The verified visitor id of this browser, or null (no cookie, or a tampered one). */
export function readVisitorId(store: CookieStore): string | null {
  return verifyVisitorCookie(
    store.get(VISITOR_COOKIE_NAME)?.value,
    env.JWT_SECRET_KEY,
  );
}

/** Mints a new visitor id and sets its signed cookie. */
export function issueVisitorId(store: CookieStore): string {
  const id = newVisitorId();
  store.set(VISITOR_COOKIE_NAME, signVisitorId(id, env.JWT_SECRET_KEY), {
    httpOnly: true,
    secure: env.NODE_ENV !== "development",
    sameSite: "lax",
    path: "/",
    maxAge: VISITOR_COOKIE_MAX_AGE_SECONDS,
  });
  return id;
}
