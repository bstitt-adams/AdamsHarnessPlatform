import { createHash, randomBytes, randomInt } from "node:crypto";

/** Crockford base32: no I, L, O or U, so codes survive being read aloud or typed. */
const CODE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
export const PAIR_CODE_LENGTH = 10;
export const PAIR_CODE_TTL_MS = 5 * 60_000;
export const DEVICE_TOKEN_TTL_MS = 30 * 24 * 60 * 60_000;
export const DEVICE_TOKEN_PREFIX = "awd_";
export const PAIR_QR_PREFIX = "ADAMS-PAIR:";

export function newPairCode(): string {
  let code = "";
  for (let i = 0; i < PAIR_CODE_LENGTH; i++) code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return code;
}

/** Uppercases and maps the letters Crockford excludes onto their look-alikes. */
export function normalizePairCode(input: string): string | null {
  const raw = input.trim().toUpperCase();
  const body = raw.startsWith(PAIR_QR_PREFIX) ? raw.slice(PAIR_QR_PREFIX.length) : raw;
  const code = body.replace(/[\s-]/g, "").replace(/[IL]/g, "1").replace(/O/g, "0");
  if (code.length !== PAIR_CODE_LENGTH) return null;
  for (const ch of code) if (!CODE_ALPHABET.includes(ch)) return null;
  return code;
}

export function newDeviceToken(): string {
  return DEVICE_TOKEN_PREFIX + randomBytes(32).toString("base64url");
}

export function isDeviceToken(value: string): boolean {
  return /^awd_[A-Za-z0-9_-]{43}$/.test(value);
}

/** Only this hash is stored; it doubles as the document id. */
export function hashSecret(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}
