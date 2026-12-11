import { drizzle } from "drizzle-orm/postgres-js";
import { describe, expect, test } from "vitest";

import * as schema from "@/drizzle/schema";

import { RECENT_LIMIT, recentMessagesQuery } from "./whatsapp-recent";

const db = drizzle.mock({ schema });

describe("recentMessagesQuery", () => {
  test("reads only strictly earlier messages, so same-second twins are not both repeats", () => {
    const query = recentMessagesQuery(db as never, {
      id: "msg-2",
      conversationId: "conv-1",
      createdAt: new Date("2026-12-11T10:00:00Z"),
    }).toSQL();
    expect(query.sql).toContain('"inbox_messages"."createdAt" < $');
    expect(query.sql).not.toContain('"createdAt" <= $');
    expect(query.sql).toContain('"inbox_messages"."id" <> $');
    expect(query.params).toContain("conv-1");
    expect(query.params).toContain("msg-2");
    expect(query.params).toContain(RECENT_LIMIT);
  });
});
