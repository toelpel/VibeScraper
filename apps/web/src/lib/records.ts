import { MEDAL_META, type ScenarioMedal } from "@vibescraper/shared";

/**
 * Personal bests per scenario — the "Ruhmeshalle". Browser-local on purpose:
 * it is meta-progression across towers, not part of any single save, and it
 * must survive deleting the tower that earned the medal.
 */
export interface ScenarioRecord {
  medal: ScenarioMedal;
  /** Sim-days the winning run took. */
  days: number;
  /** Tower score at the moment of the win. */
  score: number;
  /** ISO date of the run. */
  at: string;
}

const KEY = "vibescraper:records";

type RecordMap = Record<string, ScenarioRecord>;

function read(): RecordMap {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as RecordMap) : {};
  } catch {
    // Private mode / blocked storage / corrupt JSON — records are a nicety,
    // never a reason to break the menu.
    return {};
  }
}

export function loadRecords(): RecordMap {
  return read();
}

/** Is `a` a better run than `b`? Higher medal first, then fewer days. */
function beats(a: ScenarioRecord, b: ScenarioRecord): boolean {
  const ra = MEDAL_META[a.medal].rank;
  const rb = MEDAL_META[b.medal].rank;
  if (ra !== rb) return ra > rb;
  return a.days < b.days;
}

/** Store a finished run if it beats the previous best. Returns true if it did. */
export function submitRecord(id: string, record: ScenarioRecord): boolean {
  const all = read();
  const prev = all[id];
  if (prev && !beats(record, prev)) return false;
  all[id] = record;
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    /* storage unavailable — the run still counts on screen */
  }
  return true;
}
