import { describe, expect, test, vi } from "vitest";

vi.mock("@/integrations/redis", () => ({ redisClient: {} }));

import {
  BUSY_NOTICE_AFTER_MS,
  busyNoticeMs,
  getBusyNoticeAfterMs,
} from "./busy-notice";

function fakeDb(rows: { amount: number | null }[] | Error) {
  const limit = vi.fn(async () => {
    if (rows instanceof Error) throw rows;
    return rows;
  });
  const chain = { from: () => chain, where: () => chain, limit };
  return { select: vi.fn(() => chain) } as never;
}

describe("busy notice delay (setting 00027)", () => {
  test("defaults to 20 s, longer than the old fixed 6 s", () => {
    expect(BUSY_NOTICE_AFTER_MS).toBe(20_000);
  });

  test("seconds become milliseconds, 0 turns it off, nonsense uses the default", () => {
    expect(busyNoticeMs(15)).toBe(15_000);
    expect(busyNoticeMs(0)).toBe(0);
    expect(busyNoticeMs(null)).toBe(BUSY_NOTICE_AFTER_MS);
    expect(busyNoticeMs(-3)).toBe(BUSY_NOTICE_AFTER_MS);
    expect(busyNoticeMs(2.5)).toBe(BUSY_NOTICE_AFTER_MS);
  });

  test("a typo cannot silence it for hours: capped at 2 minutes", () => {
    expect(busyNoticeMs(9999)).toBe(120_000);
  });

  test("reads the setting row, falls back when it is missing or the read fails", async () => {
    expect(await getBusyNoticeAfterMs(fakeDb([{ amount: 30 }]))).toBe(30_000);
    expect(await getBusyNoticeAfterMs(fakeDb([]))).toBe(BUSY_NOTICE_AFTER_MS);
    const error = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    expect(await getBusyNoticeAfterMs(fakeDb(new Error("db down")))).toBe(
      BUSY_NOTICE_AFTER_MS,
    );
    error.mockRestore();
  });
});
