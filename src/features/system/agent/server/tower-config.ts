import "server-only";

import { eq, inArray } from "drizzle-orm";

import { db } from "@/drizzle";
import { SettingsTable } from "@/drizzle/schema";
import { env } from "@/env/server";
import { SYSTEM_SETTING_CODE } from "@/features/system/settings/lib/system-settings-registry";
import { ensureSystemSettingRows } from "@/features/system/settings/server/queries";
import {
  openSecret,
  sealSecret,
} from "@/features/system/settings/server/secret-box";

/** Where the agent tower is and the keys to reach it (settings 00028-00030). */
export type TowerConfig = {
  url: string;
  siteKey: string;
  adminKey: string | null;
};

type Row = {
  code: string;
  isActive: boolean | null;
  value: string | null;
};

const CODES = [
  SYSTEM_SETTING_CODE.AGENT_TOWER_URL,
  SYSTEM_SETTING_CODE.AGENT_TOWER_SITE_KEY,
  SYSTEM_SETTING_CODE.AGENT_TOWER_ADMIN_KEY,
];

/**
 * The tower config from the settings rows, or null when the tower is off:
 * the address is inactive or empty, or the site key is missing or cannot be
 * decrypted. Pure, so it is tested without a database.
 */
export function towerConfigFromRows(
  rows: readonly Row[],
  masterSecret: string,
): TowerConfig | null {
  const row = (code: string) => rows.find((r) => r.code === code);
  const address = row(SYSTEM_SETTING_CODE.AGENT_TOWER_URL);
  if (!address?.isActive || !address.value) return null;
  const siteKey = openSecret(
    row(SYSTEM_SETTING_CODE.AGENT_TOWER_SITE_KEY)?.value,
    masterSecret,
  );
  if (!siteKey) return null;
  return {
    url: address.value.replace(/\/+$/, ""),
    siteKey,
    adminKey: openSecret(
      row(SYSTEM_SETTING_CODE.AGENT_TOWER_ADMIN_KEY)?.value,
      masterSecret,
    ),
  };
}

/** Reads the tower config; a read error counts as "tower off" so the site keeps answering. */
export async function getTowerConfig(): Promise<TowerConfig | null> {
  try {
    const rows = await db
      .select({
        code: SettingsTable.code,
        isActive: SettingsTable.isActive,
        value: SettingsTable.value,
      })
      .from(SettingsTable)
      .where(inArray(SettingsTable.code, CODES));
    return towerConfigFromRows(rows, env.JWT_SECRET_KEY);
  } catch (error) {
    console.error("[agent] tower settings unavailable", error);
    return null;
  }
}

/** Saves new tower keys, encrypted. Used by key rotation only. */
export async function saveTowerKeys(keys: {
  siteKey: string;
  adminKey: string;
}): Promise<void> {
  await db.transaction(async (tx) => {
    await ensureSystemSettingRows(tx);
    for (const [code, value] of [
      [SYSTEM_SETTING_CODE.AGENT_TOWER_SITE_KEY, keys.siteKey],
      [SYSTEM_SETTING_CODE.AGENT_TOWER_ADMIN_KEY, keys.adminKey],
    ] as const) {
      await tx
        .update(SettingsTable)
        .set({
          value: sealSecret(value, env.JWT_SECRET_KEY),
          updatedBy: "system",
        })
        .where(eq(SettingsTable.code, code));
    }
  });
}
