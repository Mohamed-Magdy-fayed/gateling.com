import {
  createCipheriv,
  createDecipheriv,
  hkdfSync,
  randomBytes,
} from "node:crypto";

/**
 * Encryption at rest for setting values the server has to read back, such
 * as the agent tower keys it sends on every request. (A one-way hash only
 * works where a value is checked, never where it must be sent.)
 *
 * AES-256-GCM with a key derived from the server's JWT secret, so no new
 * Vercel variable is needed. Changing JWT_SECRET_KEY makes stored values
 * unreadable: `openSecret` then returns null and the admin re-enters them.
 */
const PREFIX = "enc:v1:";
const INFO = "gateling:settings-secret:v1";

function keyFrom(masterSecret: string): Buffer {
  return Buffer.from(
    hkdfSync("sha256", masterSecret, "gateling-settings", INFO, 32),
  );
}

export function isSealed(value: string | null | undefined): boolean {
  return typeof value === "string" && value.startsWith(PREFIX);
}

export function sealSecret(plain: string, masterSecret: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyFrom(masterSecret), iv);
  const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return PREFIX + Buffer.concat([iv, tag, body]).toString("base64url");
}

/** The plain value, or null when it is missing, not sealed, or was sealed with another secret. */
export function openSecret(
  sealed: string | null | undefined,
  masterSecret: string,
): string | null {
  if (!sealed || !isSealed(sealed)) return null;
  try {
    const raw = Buffer.from(sealed.slice(PREFIX.length), "base64url");
    if (raw.length < 29) return null;
    const decipher = createDecipheriv(
      "aes-256-gcm",
      keyFrom(masterSecret),
      raw.subarray(0, 12),
    );
    decipher.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([
      decipher.update(raw.subarray(28)),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    return null;
  }
}
