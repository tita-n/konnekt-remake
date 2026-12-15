import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

/**
 * Pure AES-256-GCM helpers with no environment reads, so seeds and scripts
 * can seal the same way the app does without importing validated env.
 */
const VERSION = "v1";

export function deriveBoxKey(authSecret: string): Buffer {
  return createHash("sha256").update(`konnekt:secret-box:${authSecret}`).digest();
}

export function sealSecretWithKey(plain: string, key: Buffer): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv.toString("base64url"), tag.toString("base64url"), ciphertext.toString("base64url")].join(".");
}

export function openSecretWithKey(sealed: string, key: Buffer): string | null {
  const [version, iv, tag, ciphertext] = sealed.split(".");
  if (version !== VERSION || !iv || !tag || !ciphertext) return null;
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([decipher.update(Buffer.from(ciphertext, "base64url")), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}
