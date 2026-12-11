import { describe, expect, it } from "vitest";

import inboxAr from "@/features/system/inbox/translations/inbox-ar";
import inboxEn from "@/features/system/inbox/translations/inbox-en";

import { markRuns } from "./message-runs";

describe("markRuns", () => {
  it("returns nothing for an empty thread", () => {
    expect(markRuns([])).toEqual([]);
  });

  it("treats a single line as a run on its own", () => {
    expect(markRuns(["ai"])).toEqual([{ startsRun: true, endsRun: true }]);
  });

  it("groups consecutive lines by the same sender", () => {
    expect(markRuns(["ai", "ai", "customer", "customer", "ai"])).toEqual([
      { startsRun: true, endsRun: false },
      { startsRun: false, endsRun: true },
      { startsRun: true, endsRun: false },
      { startsRun: false, endsRun: true },
      { startsRun: true, endsRun: true },
    ]);
  });

  it("splits the assistant and the team into separate runs", () => {
    expect(markRuns(["ai", "admin", "admin"])).toEqual([
      { startsRun: true, endsRun: true },
      { startsRun: true, endsRun: false },
      { startsRun: false, endsRun: true },
    ]);
  });
});

describe("chat widget copy", () => {
  it("has the same keys in English and Arabic", () => {
    expect(Object.keys(inboxAr.chatWidget).sort()).toEqual(
      Object.keys(inboxEn.chatWidget).sort(),
    );
  });

  it("names the assistant Adjutant in both languages", () => {
    expect(inboxEn.chatWidget.senderAi).toBe("Adjutant");
    expect(inboxAr.chatWidget.senderAi).toBe("أدجوتانت");
  });
});
