import { describe, expect, test } from "vitest";

import {
  newVisitorId,
  signVisitorId,
  verifyVisitorCookie,
} from "./visitor-cookie";

const SECRET = "a-test-secret-that-is-at-least-32-characters";

describe("the visitor cookie", () => {
  test("a new id is 32 hex characters and unique", () => {
    const id = newVisitorId();
    expect(id).toMatch(/^[0-9a-f]{32}$/);
    expect(newVisitorId()).not.toBe(id);
  });

  test("a signed id verifies back to the id", () => {
    const id = newVisitorId();
    expect(verifyVisitorCookie(signVisitorId(id, SECRET), SECRET)).toBe(id);
  });

  test("a missing or malformed cookie is rejected", () => {
    expect(verifyVisitorCookie(undefined, SECRET)).toBeNull();
    expect(verifyVisitorCookie("", SECRET)).toBeNull();
    expect(verifyVisitorCookie("nodot", SECRET)).toBeNull();
    expect(verifyVisitorCookie("abc.def", SECRET)).toBeNull();
  });

  test("a tampered id or signature is rejected", () => {
    const id = newVisitorId();
    const other = newVisitorId();
    const signature = signVisitorId(id, SECRET).split(".")[1];
    expect(verifyVisitorCookie(`${other}.${signature}`, SECRET)).toBeNull();
    expect(verifyVisitorCookie(`${id}.${signature}x`, SECRET)).toBeNull();
    expect(verifyVisitorCookie(`${id}.`, SECRET)).toBeNull();
  });

  test("a cookie signed with another secret is rejected", () => {
    const signed = signVisitorId(newVisitorId(), SECRET);
    expect(verifyVisitorCookie(signed, `${SECRET}-rotated`)).toBeNull();
  });

  test("an id that is not 32 hex characters is rejected even if signed", () => {
    expect(
      verifyVisitorCookie(signVisitorId("someone-elses-id", SECRET), SECRET),
    ).toBeNull();
  });
});
