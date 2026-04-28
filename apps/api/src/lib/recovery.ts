import { createHash, randomBytes } from "node:crypto";

/**
 * Recovery codes are the only way an anonymous player can reclaim their saves
 * after losing localStorage (private window, cleared cache, new device). They
 * substitute for a full auth system: one-shot exchange that returns the
 * original `playerId`, which the client then writes back into localStorage.
 *
 * Format: 16 chars in Crockford-base32, grouped `XXXX-XXXX-XXXX-XXXX`. We
 * exclude the easily-confused glyphs (I, L, O, U) — `normalizeRecoveryCode`
 * also coerces common typos (`I`→`1`, `O`→`0`) on input. We never store the
 * code itself; only its SHA-256 hash lives in `players.recovery_hash`.
 *
 * 16 chars × 32 alphabet = ~80 bits of entropy. Uniqueness is enforced by a
 * UNIQUE constraint on `recovery_hash`; a collision would require ~2^40
 * registrations to be likely (birthday bound) — we'll never get there.
 */
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

export function generateRecoveryCode(): string {
  const bytes = randomBytes(16);
  let raw = "";
  for (let i = 0; i < 16; i++) {
    raw += ALPHABET[bytes[i]! % ALPHABET.length];
  }
  return `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}-${raw.slice(12, 16)}`;
}

/**
 * Strip whitespace/dashes, uppercase, and coerce visually-ambiguous chars
 * onto their canonical equivalents. Returns the bare 16-char form, or null
 * if the input doesn't match the expected shape after cleanup.
 */
export function normalizeRecoveryCode(input: string): string | null {
  const cleaned = input
    .toUpperCase()
    .replace(/[\s-]+/g, "")
    .replace(/I/g, "1")
    .replace(/L/g, "1")
    .replace(/O/g, "0")
    .replace(/U/g, "V");
  if (!/^[0-9A-Z]{16}$/.test(cleaned)) return null;
  for (const ch of cleaned) {
    if (!ALPHABET.includes(ch)) return null;
  }
  return cleaned;
}

export function hashRecoveryCode(normalized: string): string {
  return createHash("sha256").update(normalized).digest("hex");
}
