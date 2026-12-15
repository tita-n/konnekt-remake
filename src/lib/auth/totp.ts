import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * RFC 6238 TOTP and RFC 4226 HOTP, implemented here so admin MFA adds no
 * dependency and can be unit-tested against the RFC vectors. SHA-1, 6 digits,
 * 30-second steps — what every authenticator app expects.
 */
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const RECOVERY_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O or 1/I
export const TOTP_STEP_SECONDS = 30;
export const TOTP_DIGITS = 6;
export const RECOVERY_CODE_COUNT = 10;

export function base32Encode(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(input: string): Buffer {
  const clean = input.toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const char of clean) {
    const index = ALPHABET.indexOf(char);
    if (index === -1) continue;
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** 160-bit secret, base32, the size authenticator apps expect. */
export function generateTotpSecret(bytes = 20): string {
  return base32Encode(randomBytes(bytes));
}

function hotp(secret: string, counter: number, digits = TOTP_DIGITS): string {
  const key = base32Decode(secret);
  const buffer = Buffer.alloc(8);
  buffer.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac("sha1", key).update(buffer).digest();
  const offset = (digest.at(-1) ?? 0) & 0x0f;
  const a = digest[offset] ?? 0;
  const b = digest[offset + 1] ?? 0;
  const c = digest[offset + 2] ?? 0;
  const d = digest[offset + 3] ?? 0;
  const binary = ((a & 0x7f) << 24) | ((b & 0xff) << 16) | ((c & 0xff) << 8) | (d & 0xff);
  return String(binary % 10 ** digits).padStart(digits, "0");
}

export function totpAt(secret: string, at: Date | number = new Date(), digits = TOTP_DIGITS): string {
  const ms = at instanceof Date ? at.getTime() : at;
  return hotp(secret, Math.floor(ms / 1000 / TOTP_STEP_SECONDS), digits);
}

/**
 * Verify one code, allowing the step before and after for clock drift. The
 * comparison is constant time and the input must be exactly six digits.
 */
export function verifyTotp(
  secret: string,
  code: string,
  options: { at?: Date | number; window?: number; digits?: number } = {},
): boolean {
  const digits = options.digits ?? TOTP_DIGITS;
  const normalized = code.replace(/\s+/g, "");
  if (!new RegExp(`^\\d{${digits}}$`).test(normalized)) return false;
  const ms = options.at instanceof Date ? options.at.getTime() : (options.at ?? Date.now());
  const counter = Math.floor(ms / 1000 / TOTP_STEP_SECONDS);
  const window = options.window ?? 1;
  const supplied = Buffer.from(normalized);
  let matched = false;
  for (let offset = -window; offset <= window; offset += 1) {
    if (counter + offset < 0) continue;
    const expected = Buffer.from(hotp(secret, counter + offset, digits));
    if (expected.length === supplied.length && timingSafeEqual(expected, supplied)) matched = true;
  }
  return matched;
}

export function totpUri(input: { secret: string; account: string; issuer?: string }): string {
  const issuer = input.issuer ?? "Konnekt";
  const label = encodeURIComponent(`${issuer}:${input.account}`);
  const params = new URLSearchParams({
    secret: input.secret,
    issuer,
    algorithm: "SHA1",
    digits: String(TOTP_DIGITS),
    period: String(TOTP_STEP_SECONDS),
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}

export function generateRecoveryCode(): string {
  const bytes = randomBytes(8);
  const chars = Array.from(bytes, (byte) => RECOVERY_ALPHABET[byte % RECOVERY_ALPHABET.length]).join("");
  return `${chars.slice(0, 4)}-${chars.slice(4)}`;
}

/** Accept the code with or without the dash and in any case. */
export function normalizeRecoveryCode(code: string): string {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, "");
}
