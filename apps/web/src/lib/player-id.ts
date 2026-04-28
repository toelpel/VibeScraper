const KEY = "vibescraper.playerId";

function uuidv4(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  // Fallback — good enough for anonymous identification.
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export function getOrCreatePlayerId(): string {
  let id = localStorage.getItem(KEY);
  if (!id) {
    id = uuidv4();
    localStorage.setItem(KEY, id);
  }
  return id;
}

/**
 * Overwrite the locally-cached player id. Used by the recovery flow after a
 * successful `/api/player/recover` exchange so the new browser starts owning
 * the original player's saves on the very next request.
 */
export function setPlayerId(next: string): void {
  if (!/^[0-9a-f-]{36}$/i.test(next)) {
    throw new Error("invalid player id");
  }
  localStorage.setItem(KEY, next.toLowerCase());
}
