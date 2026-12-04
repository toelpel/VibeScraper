import { earnedAchievements, type GameState } from "@vibescraper/shared";

/**
 * Earned achievements, browser-local — like the scenario records they are
 * meta-progression across towers and must outlive any single save.
 * Maps achievement id → ISO date it was first earned.
 */
const KEY = "vibescraper:achievements";

type EarnedMap = Record<string, string>;

export function loadEarned(): EarnedMap {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as EarnedMap) : {};
  } catch {
    return {};
  }
}

/**
 * Check the tower against the catalog and persist anything new. Returns the
 * ids that were earned *by this call*, so the caller can celebrate each one
 * exactly once.
 */
export function syncAchievements(state: GameState): string[] {
  const earned = loadEarned();
  const fresh = earnedAchievements(state).filter((id) => earned[id] === undefined);
  if (fresh.length === 0) return fresh;
  const now = new Date().toISOString();
  for (const id of fresh) earned[id] = now;
  try {
    localStorage.setItem(KEY, JSON.stringify(earned));
  } catch {
    /* storage unavailable — still toast, it just won't persist */
  }
  return fresh;
}
