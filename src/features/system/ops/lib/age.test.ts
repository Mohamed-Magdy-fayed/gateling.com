import { describe, expect, it } from "vitest";

import { ageParts } from "./age";

describe("ageParts", () => {
  it.each([
    [0, -0, "second"],
    [45, -45, "second"],
    [60, -1, "minute"],
    [725, -12, "minute"],
    [3600, -1, "hour"],
    [90_000, -1, "day"],
  ])("%s seconds", (seconds, value, unit) => {
    expect(ageParts(seconds)).toEqual({ value, unit });
  });
  it("clamps a negative age (clock skew) to zero", () => {
    expect(ageParts(-30).unit).toBe("second");
    expect(Math.abs(ageParts(-30).value)).toBe(0);
  });
});
