import { describe, expect, test, vi } from "vitest";

vi.mock("@/drizzle", () => ({ db: {} }));
vi.mock("@/env/server", () => ({ env: { JWT_SECRET_KEY: "x".repeat(40) } }));
vi.mock("@/features/system/settings/server/queries", () => ({
  ensureSystemSettingRows: vi.fn(),
}));

import { sealSecret } from "@/features/system/settings/server/secret-box";

import { towerConfigFromRows } from "./tower-config";

const SECRET = "a-test-jwt-secret-that-is-long-enough-123";
const rows = (
  over: {
    active?: boolean;
    url?: string | null;
    site?: string | null;
    admin?: string | null;
  } = {},
) => [
  {
    code: "00028",
    isActive: over.active ?? true,
    value: over.url === undefined ? "https://tower.example/" : over.url,
  },
  {
    code: "00029",
    isActive: true,
    value: over.site === undefined ? sealSecret("site-key", SECRET) : over.site,
  },
  {
    code: "00030",
    isActive: true,
    value:
      over.admin === undefined ? sealSecret("admin-key", SECRET) : over.admin,
  },
];

describe("tower config from settings", () => {
  test("decrypts the keys and trims the address", () => {
    expect(towerConfigFromRows(rows(), SECRET)).toEqual({
      url: "https://tower.example",
      siteKey: "site-key",
      adminKey: "admin-key",
    });
  });

  test("off when the address is switched off or empty", () => {
    expect(towerConfigFromRows(rows({ active: false }), SECRET)).toBeNull();
    expect(towerConfigFromRows(rows({ url: null }), SECRET)).toBeNull();
  });

  test("off when the site key is missing, plain text or sealed with another secret", () => {
    expect(towerConfigFromRows(rows({ site: null }), SECRET)).toBeNull();
    expect(towerConfigFromRows(rows({ site: "site-key" }), SECRET)).toBeNull();
    expect(
      towerConfigFromRows(rows(), "another-secret-that-is-long-enough-456"),
    ).toBeNull();
  });

  test("no admin key still lets the chat use the tower", () => {
    expect(
      towerConfigFromRows(rows({ admin: null }), SECRET)?.adminKey,
    ).toBeNull();
  });
});
