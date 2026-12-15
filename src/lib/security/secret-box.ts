import "server-only";
import { env } from "@/lib/env";
import { deriveBoxKey, openSecretWithKey, sealSecretWithKey } from "./secret-box-core";

/**
 * Small authenticated-encryption box for at-rest credentials (the TOTP seed).
 * AES-256-GCM with a key derived from AUTH_SECRET, so a database dump alone
 * cannot mint admin codes. Rotating AUTH_SECRET forces re-enrolment; that is
 * the intended trade-off and is documented.
 */
export function sealSecret(plain: string): string {
  return sealSecretWithKey(plain, deriveBoxKey(env.AUTH_SECRET));
}

export function openSecret(sealed: string): string | null {
  return openSecretWithKey(sealed, deriveBoxKey(env.AUTH_SECRET));
}
