# Synergie-Ketten

## Status
**Shipped**. `packages/shared/src/synergies.ts` mit `SynergyChain`-Typen (Logistik / Tech / Hospitality / Entertainment / Transport / Wellness / Service / Noise), themen-gruppierten Regeln, `computeSynergies()` + `previewSynergies()`. Build-Menu hat Synergy-`⚡`-Badge + Hover-Tooltip; RoomDetail listet aktive Boni mit Quellen; DemandHud nutzt Synergie-Hinweise.

---

Räume verstärken sich durch räumliche Nähe — wie Cities-Skylines-Distrikte
oder Project-Highrise-Adjazenz-Boni. Macht Layout-Entscheidungen
strategisch interessant statt rein "Geld pro Slot maximieren".

## Architektur

### `packages/shared/src/synergies.ts` (neu)

```ts
export interface SynergyRule {
  /** Room that gets the bonus. */
  beneficiary: RoomKind;
  /** Room that grants the bonus when nearby. */
  source: RoomKind;
  /** Max distance in *cells* (Chebyshev: same floor & abs(dx) <= N, or floor±1). */
  withinFloors: number;
  withinCells: number;
  /** Multiplier on rent (e.g. 1.3 = +30%). */
  rentMul: number;
  /** Optional happiness delta on residents/guests. */
  happinessBonus?: number;
  /** Display label: "Lager versorgt". */
  label: string;
  /** One-line tip shown in build menu. */
  tip: string;
}

export const SYNERGY_RULES: SynergyRule[];

export interface RoomSynergy {
  /** Final rent multiplier (1.0 = no bonus, 1.3 = +30%). */
  rentMul: number;
  /** Per-source breakdown for UI. */
  sources: Array<{ label: string; bonus: number; sourceRoomId: string }>;
  /** Aggregated happiness bonus for residents/employees of this room. */
  happiness: number;
}

export function computeSynergies(rooms: PlacedRoom[]): Map<string, RoomSynergy>;
```

### Concrete rules (initial set)

| Beneficiary  | Source         | Range          | rentMul | Tip                                                  |
|--------------|----------------|----------------|---------|------------------------------------------------------|
| shop         | warehouse      | ±1 floor, 4 c. | +30%    | "Lager in der Nähe versorgt den Shop schneller"      |
| restaurant   | warehouse      | ±1 floor, 4 c. | +20%    | "Lager liefert frische Zutaten"                      |
| office       | coworking      | ±1 floor, 5 c. | +15%    | "Coworking inspiriert Büros nebenan"                 |
| office       | cafe           | same floor, 6  | +12%    | "Café-Pause boostet Produktivität"                   |
| condo        | rooftop-garden | within 3 floor | happiness +6 | "Grün-Blick beruhigt"                          |
| condo        | gym            | within 4 floor | happiness +4 | "Fitness im Haus"                              |
| condo        | clinic         | within 4 floor | happiness +5 | "Arzt griffbereit"                             |
| hotel        | restaurant     | ±2 floor       | +20%    | "Restaurant zieht Hotelgäste"                        |
| cinema       | restaurant     | ±2 floor       | +15%    | "Pre-show dinner"                                    |
| coworking    | cafe           | same floor, 4  | +18%    | "Kaffee macht das Coworking voll"                    |
| office       | data-center    | within 2 floor | +10%    | "Schneller Datenzugriff"                             |
| restaurant   | cafe           | same floor, 6  | -10%    | (Konkurrenz — Café knabbert Mittagsgeschäft)         |

### Anti-Synergie (optional)
| Beneficiary  | Anti-Source    | Range          | rentMul | Reason                                               |
|--------------|----------------|----------------|---------|------------------------------------------------------|
| condo        | warehouse      | ±1 floor, 4 c. | -8%     | Lärm/Verkehr                                         |
| hotel        | warehouse      | ±1 floor, 4 c. | -10%    | Lieferverkehr                                        |

## Integration

### `economy.ts`
- Neuer Parameter: `computeIncomeForTick(rooms, tick, synergies?)`
- Wenn synergies gegeben: `rent_actual = rent_base * synergy.rentMul`

### `happiness.ts`
- `computeHappiness` greift auf `synergy.happiness` für die `homeRoomId` zu
- Garten-Boni etc. fließen direkt in den Wohlfühlfaktor

### `tick()` in game.ts
- Vor `computeIncomeForTick`: `synergies = computeSynergies(state.rooms)`
- An economy + happiness weitergeben

### UI
- **RoomDetail**: Section "Synergien" mit "+30% Lager (Etage 5, links)" — clickbar zur Quelle
- **BuildMenu Hover**: Tooltip "Tipp: Neben Lager platzieren für +30%"
- **Build-Plane Ghost**: kleines Plus-Symbol zeigt potentiellen Synergie-Bonus VOR Platzierung (im 2D als kleine grüne "+15%" über dem Ghost)

## Effort
- **M** (mittel): pure-function + 1 Map-Lookup pro Raum pro tick. UI Anzeige
  ist kompakt. Tests trivial (gegebenes Layout → erwartete Map).
- Risikofrei: optional, default-aus für alte Saves. Keine Schema-Migration.

## Done-Kriterien
- 5+ Synergie-Regeln aktiv
- RoomDetail zeigt aktive Boni mit Quellen
- BuildMenu hint zeigt Tipps
- Income matches displayed multipliers
