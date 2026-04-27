# Demand-UI: "Was wollen meine Leute?"

## Status
**Shipped**. `packages/shared/src/demand.ts` exportiert `computeDemand(state)` mit den geplanten `DemandKind`-Typen (`missing-room-kind`, `overcrowded-room`, `high-commute`, `low-happiness-cohort`, `star-progression`, `synergy-opportunity`, `first-steps`). `apps/web/src/components/DemandHud.vue` zeigt priorisierte Karten; Klick auf Karte mit `suggestedRoomKind` öffnet das Build-Menu vorausgewählt.

---

Aktuell muss der Spieler aus dem Trial-and-Error herausfinden, ob seine
Bewohner glücklich sind. Wir wollen einen klaren Demand-Stream, der zeigt:
**welche Bedürfnisse sind offen, welche Investitionen würden den Tower
voranbringen?**

## Konzept

Ein kompaktes **DemandHud-Panel** (rechts mittig oder unter Quests),
zeigt 3-5 priorisierte Hinweise als Karten:

```
🍽 Restaurant fehlt
   3 Bewohner würden Mittagessen wollen.
   → +18% Zufriedenheit erwartet

📚 Kein Bibliothek-Angebot
   Künstler:innen und Schreiber:innen vermissen Ruhe.

⚡ 3★ braucht: 12 Räume, Restaurant, 2 Aufzüge
   Aktuell: 8 Räume, kein Restaurant, 0 Aufzüge

🚇 Pendelzeit kritisch (45 min Ø)
   Mehr Aufzüge oder Treppen platzieren.

🏢 Coworking ausgelastet
   2 von 6 Hot-Desks pro Slot überfüllt → Erweitern.
```

## Architektur

### `packages/shared/src/demand.ts` (neu)

```ts
export type DemandKind =
  | "missing-room-kind"
  | "overcrowded-room"
  | "high-commute"
  | "low-happiness-cohort"
  | "star-progression"
  | "vibe-mismatch"
  | "synergy-opportunity";

export interface DemandItem {
  id: string;
  kind: DemandKind;
  /** Priority 0..100 — UI sorts descending. */
  priority: number;
  icon: string;
  title: string;
  /** One sentence body. */
  body: string;
  /** Optional CTA — room kind to suggest, or null for general advice. */
  suggestedRoomKind?: RoomKind;
  /** Estimated happiness/income gain. */
  expectedGain?: string;
}

export function computeDemand(state: GameState): DemandItem[];
```

### Sources of demand

1. **Missing room kinds** (highest priority for early game)
   - No Restaurant && >3 residents → suggest Restaurant
   - No Coworking && >5 employees → suggest Coworking
   - No Garden/Gym/Library && >10 residents → suggest amenity
2. **Overcrowded rooms** (slot occupancy >85%)
   - "X is bursting at the seams — build another Y"
3. **High commute** (avgCommuteMin > 30)
   - Suggest more elevators/stairs
4. **Low-happiness cohort** (≥3 residents with happiness <40)
   - Aggregate move-out reasons, present top one
5. **Star progression** — what's missing for next ★
6. **Vibe mismatch** — too many corporate-leaning archetypes but tower is bohemian
7. **Synergy opportunity** — "Add Lager next to Shop to gain +30%"

### Vue component: `DemandHud.vue`

- Position: top-right, under HUD bar (similar height to QuestsPanel)
- Compact card list, max 4 visible (scroll for more)
- Klick auf Karte → wenn `suggestedRoomKind`, öffne Build-Menu mit dieser Auswahl
- Subtle pulse animation on new demands

### Integration
- `useGameStore` exposes `computed(() => computeDemand(state))`
- Recomputed lazy on state change
- Show count badge on collapsed toggle

## Effort
- **M-L**: pure function easy, but the heuristics need tuning so demands
  feel right (not annoying, not ignored). Needs playtest pass.

## Done-Kriterien
- Demand-Cards zeigen je nach Tower-Status passende Hinweise
- Klick-CTA leitet User zur Lösung (Build Menu prefilled)
- Funktioniert für leeren Tower (Onboarding-mäßig: "Erstmal Lobby ausbauen")
- Funktioniert für vollen Tower (Synergie-Hinweise)

## Sequenz
1. Erst Synergien implementieren (eigener Plan)
2. Dann Demand-UI bauen (zeigt auch Synergie-Möglichkeiten)
3. Dann Tutorial/Onboarding (nutzt Demand als Hint-System)
