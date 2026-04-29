import type { GameState } from "./game-state.js";
import { ROOM_EMPLOYEES, ROOM_RESIDENTS } from "./persons.js";
import type { RoomKind } from "./rooms.js";

/**
 * RCI-style demand pressure — at-a-glance "what does my tower need next?"
 * across four broad categories. Complementary to `demand.ts` (which surfaces
 * concrete actionable cards): this module returns *bar values* the HUD can
 * render as a Cities-Skylines-style RCI strip.
 *
 * Each category compares the *capacity* the player has built (supply) against
 * the *population pressure* on that category (demand). The result is a signed
 * pressure value in [-100, +100]:
 *   - +100 = critical deficit (build more!)
 *   -    0 = balanced
 *   - -100 = oversupply (no urgency to build more here)
 *
 * Pure function: same state → same pressures, every time.
 */

export type DemandCategory = "wohnen" | "arbeit" | "service" | "kultur";

export interface DemandPressureItem {
  category: DemandCategory;
  /** Long label for the HUD. */
  label: string;
  /** 2-3 letter short label for tight mobile layouts. */
  shortLabel: string;
  icon: string;
  /** CSS color for the bar fill (warm / saturated). */
  color: string;
  /** Built capacity in this category. */
  supply: number;
  /** Population pressure on this category. */
  demand: number;
  /** Signed pressure value in [-100, +100]. */
  pressure: number;
  /** Absolute magnitude in [0, 100] — convenient for bar fills. */
  magnitude: number;
  /** Discretised status for color/text. */
  level: "surplus" | "balanced" | "demand" | "urgent";
  /** RoomKinds the player might consider building to relieve this pressure. */
  suggested: RoomKind[];
  /** Short German explanation for tooltip / detail. */
  detail: string;
}

/** Visitor service-capacity per room kind (people served per peak hour). */
const SERVICE_CAP: Partial<Record<RoomKind, number>> = {
  restaurant: 28,
  cafe: 18,
  "rooftop-bar": 22,
  "party-hall": 60,
  hotel: 4, // small breakfast nook contribution
};

/** Leisure-capacity per culture room (people who can enjoy it per peak hour). */
const CULTURE_CAP: Partial<Record<RoomKind, number>> = {
  cinema: 40,
  library: 18,
  "rooftop-garden": 14,
  gym: 22,
  "yoga-studio": 14,
  "art-gallery": 18,
  clinic: 12,
  cathedral: 24,
};

/** RoomKinds the demand-bar will offer as quick-build suggestions. */
const SUGGESTED: Record<DemandCategory, RoomKind[]> = {
  wohnen: ["condo", "hotel"],
  arbeit: ["office", "coworking", "shop", "data-center"],
  service: ["restaurant", "cafe", "rooftop-bar", "party-hall"],
  kultur: ["rooftop-garden", "gym", "library", "cinema", "yoga-studio", "art-gallery"],
};

const LABELS: Record<DemandCategory, { label: string; shortLabel: string; icon: string; color: string }> = {
  wohnen: { label: "Wohnen", shortLabel: "Wo", icon: "🏠", color: "#9de6a8" },
  arbeit: { label: "Arbeit", shortLabel: "Ar", icon: "💼", color: "#7fb6f0" },
  service: { label: "Service", shortLabel: "Se", icon: "🍽", color: "#ff9d6a" },
  kultur: { label: "Kultur", shortLabel: "Ku", icon: "🎭", color: "#c4a8ff" },
};

function sumCapacity(state: GameState, table: Partial<Record<RoomKind, number>>): number {
  let total = 0;
  for (const r of state.rooms) {
    total += table[r.kind] ?? 0;
  }
  return total;
}

/**
 * Convert (supply, demand) into a signed pressure value in [-100, +100].
 *
 * Formula:
 *   pressure = (demand - supply) / max(supply, demand, EPS)  ∈ [-1, 1]
 *
 * The denominator scales with whichever side is larger so a tower with 2
 * residences and 0 employees doesn't show "infinite" surplus.
 */
function pressureOf(supply: number, demand: number): number {
  const denom = Math.max(supply, demand, 4);
  return Math.max(-1, Math.min(1, (demand - supply) / denom)) * 100;
}

function levelOf(pressure: number): "surplus" | "balanced" | "demand" | "urgent" {
  if (pressure >= 60) return "urgent";
  if (pressure >= 25) return "demand";
  if (pressure >= -25) return "balanced";
  return "surplus";
}

export function computeDemandPressure(state: GameState): DemandPressureItem[] {
  const persons = state.persons ?? [];
  let residents = 0;
  let guests = 0;
  let employees = 0;
  for (const p of persons) {
    if (p.role === "resident") residents++;
    else if (p.role === "guest") guests++;
    else employees++;
  }
  const totalPop = residents + guests + employees;
  const stars = Math.max(1, state.stars);

  // -- Wohnen -----------------------------------------------------------
  // Supply = static resident slots from condos + hotels (matches the spawner).
  // Demand = employees who currently commute in + ambient appeal pressure.
  // The intuition: every employee who works in your tower is a candidate to
  // *also* live there if you build the right home for them.
  const wohnenSupply = sumCapacity(state, ROOM_RESIDENTS);
  const wohnenAmbient = stars * 3 + Math.round(employees * 0.3);
  const wohnenDemand = employees + Math.round(guests * 0.4) + wohnenAmbient + 4;

  // -- Arbeit -----------------------------------------------------------
  // Supply = static employee slots across workplace rooms.
  // Demand = working-age residents (people who could work) + ambient
  //          growth driven by tower stars.
  const arbeitSupply = sumCapacity(state, ROOM_EMPLOYEES);
  const arbeitAmbient = stars * 4 + 2;
  // Roughly 80% of residents are working-age (not "young" + a slice of "senior").
  const arbeitDemand = Math.round(residents * 0.8) + arbeitAmbient;

  // -- Service ----------------------------------------------------------
  // Supply = visitor capacity of restaurants/cafes/bars/event halls.
  // Demand = everyone in the tower needs to eat/drink + a base appeal floor
  //          so a fresh tower already shows demand for at least one cafe.
  const serviceSupply = sumCapacity(state, SERVICE_CAP);
  const serviceDemand = Math.round(totalPop * 1.1) + stars * 4 + 6;

  // -- Kultur -----------------------------------------------------------
  // Supply = leisure capacity (cinemas, libraries, gyms, gardens, ...).
  // Demand = residents and guests want leisure; employees enjoy a small slice
  //          on lunch breaks. Floor is small — no point pushing culture in a
  //          starter tower with 2 offices.
  const kulturSupply = sumCapacity(state, CULTURE_CAP);
  const kulturDemand = Math.round(residents * 0.9 + guests * 0.7 + employees * 0.25) + stars * 2;

  function build(
    cat: DemandCategory,
    supply: number,
    demand: number,
    detail: string,
  ): DemandPressureItem {
    const meta = LABELS[cat];
    const pressure = Math.round(pressureOf(supply, demand));
    return {
      category: cat,
      label: meta.label,
      shortLabel: meta.shortLabel,
      icon: meta.icon,
      color: meta.color,
      supply,
      demand,
      pressure,
      magnitude: Math.abs(pressure),
      level: levelOf(pressure),
      suggested: SUGGESTED[cat],
      detail,
    };
  }

  return [
    build(
      "wohnen",
      wohnenSupply,
      wohnenDemand,
      `Plätze: ${wohnenSupply} · Bedarf: ${wohnenDemand} (Mitarbeitende ${employees}, Gäste ${guests})`,
    ),
    build(
      "arbeit",
      arbeitSupply,
      arbeitDemand,
      `Stellen: ${arbeitSupply} · Nachfrage: ${arbeitDemand} (${residents} Bewohner suchen Jobs)`,
    ),
    build(
      "service",
      serviceSupply,
      serviceDemand,
      `Kapazität: ${serviceSupply} · Nachfrage: ${serviceDemand} (${totalPop} Personen im Turm)`,
    ),
    build(
      "kultur",
      kulturSupply,
      kulturDemand,
      `Kapazität: ${kulturSupply} · Nachfrage: ${kulturDemand} (Freizeitbedarf)`,
    ),
  ];
}
