import { describe, expect, test } from "vitest";

import { isSealed, openSecret, sealSecret } from "./secret-box";

const SECRET = "a-test-jwt-secret-that-is-long-enough-123";

describe("secret box", () => {
  test("round-trips and never stores the plain value", () => {
    const sealed = sealSecret("tower-key-123", SECRET);
    expect(isSealed(sealed)).toBe(true);
    expect(sealed).not.toContain("tower-key-123");
    expect(openSecret(sealed, SECRET)).toBe("tower-key-123");
  });

  test("the same value seals differently each time", () => {
    expect(sealSecret("x", SECRET)).not.toBe(sealSecret("x", SECRET));
  });

  test("another secret, a tampered value or a plain value opens to null", () => {
    const sealed = sealSecret("tower-key-123", SECRET);
    expect(
      openSecret(sealed, "another-secret-that-is-long-enough-456"),
    ).toBeNull();
    const tampered = `${sealed.slice(0, -2)}${sealed.endsWith("A") ? "B" : "A"}A`;
    expect(openSecret(tampered, SECRET)).toBeNull();
    expect(openSecret("tower-key-123", SECRET)).toBeNull();
    expect(openSecret(null, SECRET)).toBeNull();
  });
});
