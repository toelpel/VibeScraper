# Untergrund-System (Phase 4)

**Status:** In progress (started 2026-04-30)
**Umfang:** XL — neue Floor-Domäne (negative Floors), 7 neue Räume, neue Tech-Branch, neue Synergie-Klasse, Renderer-Atmosphäre, Save-Migration.
**Vorgänger:** `underground-floors.md` (frozen — der schmale Vorgänger-Plan deckte nur `parking` + `metro` ab; dieser Plan ist die ausgebaute Variante).

## Vision

Der Untergrund ist nicht "mehr Bauplatz nach unten", sondern **eine eigene Welt mit eigenen Regeln**:

- **Keine Fenster** → Innenbeleuchtung wird dominant. Räume leuchten 24/7 warm und sind nachts besonders auffällig.
- **Kein Tag/Nacht-Zyklus außen sichtbar** → eigene visuelle Signatur, andere Atmosphäre.
- **Excavation-Kosten** → tieferer Untergrund kostet exponentiell mehr (Aushub, Statik). Soft-Cap statt harter Grenze.
- **Eigene Vibe-Modifikatoren** → Untergrund boostet *Bohemian / Gritty / Luxe*, dämpft *Eco*.
- **Erzählerische Tiefe** → Speakeasy, Weinkeller, geheime Werkstatt — der Untergrund hat **Charakter**.

## Goals & Acceptance

- Spieler:innen können Räume auf Floor `-1` bis `-4` bauen.
- Mindestens 7 thematische Untergrund-Räume mit klaren Synergien zur Oberfläche.
- Sichtbar **anders** als oberirdisch (Hintergrund, Beleuchtung, Atmosphäre).
- Synergien sind erkennbar (UI-Hinweise, Tooltip-Text).
- Save-Migration funktioniert; alte Saves laden ohne Datenverlust.
- 60+ FPS auch mit gefülltem Untergrund.
- Keine Regression in bestehenden Features (Aufzüge, Person-Sim, Events).

---

## Domain Design

### MIN_FLOOR / MAX_FLOOR
- `MIN_FLOOR = -4` (4 Untergeschosse)
- `MAX_FLOOR = 80` (bestehend)
- Das `-4` ist großzügig — die meisten Spieler:innen werden nur 1-2 Etagen tief gehen.

### RoomSpec-Erweiterung
```ts
interface RoomSpec {
  // ...bestehend
  /** Wenn true, darf nur auf Floor < 0 gebaut werden. */
  requiresUnderground?: boolean;
  /** Wenn true, darf nur auf Floor >= 0 gebaut werden. */
  forbidsUnderground?: boolean;
  /** Optional: nur exakt eine Instanz erlaubt (für Spezial-Räume). */
  singleton?: boolean;
}
```

### Aushub-Kosten
- Pro Etage tiefer kostet das Bauen mehr: Multiplikator `1 + 0.25 * |floor|`
- Floor `-1`: 1.25× Baukosten, `-2`: 1.50×, `-3`: 1.75×, `-4`: 2.00×
- Neue Funktion `excavationMultiplier(floor)` in `economy.ts` oder `rooms.ts`
- Wird in `effectiveCost(kind, floor)` (build store) genutzt
- Anzeige im Build-Menü (Tooltip: "+25% Aushubkosten unter Floor 0")

---

## Räume

### Tier 1 — Infrastruktur (sofort verfügbar oder günstig)

#### 1. **Tiefgarage** (`parking`)
- 4×1, $80'000 (Basis), `requiresUnderground`, Kategorie `transport`
- Rent: 4/min (Stellplatz-Gebühr), Maintenance: 1/min, 0-24h aktiv
- **Synergie:** "Pendlerkomfort" — pro Tiefgarage im Tower +4% Office/Condo-Miete bis cap (3 Garagen = +12%)
- Visual: Auto-Silhouetten in 2-3 Stellplätzen, gelbe Linien, Rampe-Andeutung
- Tech: Starter (kein Unlock nötig) — Untergrund einsteiger-freundlich

#### 2. **Lager-Untergrund** (`storage`)
- 2×1, $80'000, `requiresUnderground`, Kategorie `commerce`
- Rent: 2/min, Maintenance: 1/min, 0-24h
- **Synergie:** versorgt Shops/Restaurants/Cafés bis 6 Etagen ÜBER ihm (anders als oberirdisches `warehouse`, das nur in Reichweite versorgt) — der "logistische Schacht"-Effekt
- Visual: Regalreihen, Kisten, Hubwagen, Lampen
- Tech: Starter

### Tier 2 — Service (nach erstem Unlock)

#### 3. **Heizungsraum** (`boiler-room`)
- 2×1, $150'000, `requiresUnderground`, `singleton: true` (nur einer pro Tower), Kategorie `operations`
- Rent: 0, Maintenance: 4/min
- **Effekt:** Tower-weiter -15% Maintenance auf alle Räume (basis)
- Visual: Großer Boiler, Rohre, Manometer, warmer Glow, Dampf-Partikel
- Tech: `und-boiler` (T1, neue Branch)

#### 4. **Werkstatt** (`workshop`)
- 2×1, $200'000, `requiresUnderground`, Kategorie `operations`
- Rent: 0, Maintenance: 3/min
- **Synergie:** -25% Maintenance für `data-center`, `ev-charger`, `elevator-shaft`, `gym` im Tower
- Visual: Werkbank, Werkzeug-Wand, Schraubstock, Funkenflug-Partikel (selten)
- Tech: `und-workshop` (T2)

#### 5. **Wäscherei** (`laundry`)
- 2×1, $180'000, `requiresUnderground`, Kategorie `operations`
- Rent: 5/min, Maintenance: 2/min, 6-22h
- **Synergie:** +12% Hotel-Miete, +6% Spa/Yoga-Miete tower-weit (max 1 wirksam)
- Visual: Waschmaschinen-Reihe, hängende Tücher, Dampf
- Tech: `und-laundry` (T2)

### Tier 3 — Charakter-Räume (das Herz des Untergrunds)

#### 6. **Speakeasy** (`speakeasy`)
- 3×1, $400'000, `requiresUnderground`, Kategorie `hospitality`
- Rent: 80/min (sehr hoch!), Maintenance: 12/min, 19-30h (nur abends/nachts)
- weekendMul: 1.6
- **Synergie:** boostet Tower-Vibe Richtung *Bohemian* + *Luxe*; +3 Tower-Happiness für Bewohner
- Visual: Backbar mit Flaschenwand, Kupferlampen, samtene Sessel-Silhouetten, Speakeasy-Schild "Open"
- Tech: `und-speakeasy` (T3)
- **Anti-Synergie:** -5% Wohnungsmiete in unmittelbarer Nähe (Lärm)

#### 7. **Weinkeller** (`wine-cellar`)
- 2×1, $250'000, `requiresUnderground`, Kategorie `hospitality`
- Rent: 6/min (sehr niedrig — ist primär Synergie-Multiplikator), Maintenance: 2/min
- **Synergie:** +18% Restaurant-Miete, +12% Café-Miete, +10% Bar-Miete tower-weit
- Visual: Wein-Regale, Flaschen-Reihen, Tonnen, gedimmtes warmes Licht
- Tech: `und-cellar` (T2)

### Future / Nice-to-have (in Folge-Phasen)

- **Jazz-Club** — alternative Entertainment, kleiner als Party-Hall
- **Bowling-Bahn** — 4×1, Leisure, weekendMul hoch
- **Karaoke-Bunker** — Glücks-Boost für Bewohner
- **Bunker / Civil Defense** — reduziert Event-Schwere
- **Salzgrotte** — Wellness, Premium-Spa
- **Pilzfarm / Hydroponik** — Eco-Vibe, versorgt Restaurant/Café
- **Antike Ruinen** — Random-Event-Trigger beim ersten Aushub auf -3
- **Krypto-Mine** — High-Risk-Income

In dieser Phase liefere ich die ersten 7 Räume + Foundation. Alles weitere bleibt als Roadmap-Eintrag.

---

## Tech-Tree: Neue Branch `untergrund`

| Node-ID | Tier | Cost | Prereqs | Effekt |
|---|---|---|---|---|
| `und-foundation` | 1 | 2 | — | unlock `parking`, `storage` (start beide gleichzeitig) |
| `und-boiler` | 2 | 4 | `und-foundation` | unlock `boiler-room` |
| `und-cellar` | 2 | 3 | `und-foundation` | unlock `wine-cellar` |
| `und-workshop` | 3 | 5 | `und-boiler` | unlock `workshop` |
| `und-laundry` | 3 | 4 | `und-foundation` | unlock `laundry` |
| `und-speakeasy` | 3 | 6 | `und-cellar` | unlock `speakeasy`, +6% Hospitality-Miete |
| `und-deeper` | 4 | 8 | `und-workshop`, `und-laundry` | -10% Aushubkosten ALLER Untergrund-Räume |
| `und-master` | 5 | 12 | `und-deeper`, `und-speakeasy` | +8 Tower-Happiness, +12% Untergrund-Miete |

Hinweis: `parking` und `storage` sind eigentlich Starter-mäßig billig, aber der erste Tech-Schritt `und-foundation` (T1, 2 TP) bleibt als Gate, damit Spieler:innen den Untergrund **bewusst freischalten** und nicht zufällig hineinstolpern. Tech-Tree-Eintrag bekommt eigene Iconographie.

Die bestehende `metro`-Station bleibt im `operations`-Branch (gewachsene Position), wird aber per `forbidsUnderground = false` für Floor `-1` umgewidmet. Wenn das zu invasiv ist: Metro nur auf Floor 0 lassen für diese Phase.

---

## Synergien

### Neue Synergie-Chain `underground`
```ts
underground: {
  label: "Untergrund-Logistik",
  color: "#a07c5c",
  blurb: "Versorgung & Service aus dem Tiefgeschoss",
}
```

### Neue Regeln (in `synergies.ts`)
```
storage   → shop/restaurant/cafe   (anywhere in tower, +18%/+15%/+10%)  // "Tiefgaragen-Versorgung"
storage   → office                 (anywhere, +6%) // "Akten im Keller"
laundry   → hotel/yoga-studio      (anywhere, +12%/+8%)
wine-cellar → restaurant/cafe/rooftop-bar (anywhere, +18%/+12%/+10%)
workshop  → data-center/ev-charger/gym (anywhere, +10%/+8%/+8% via maint-mul-style synergy)
speakeasy → condo                  (within 3 floors, -5% rent — Lärm) — Anti-Synergie
parking   → office/condo           (handled NICHT als rule, sondern via "amenity-bonus" Funktion in happiness.ts — pro Tiefgarage +3 Happiness gecappt bei 3)
boiler-room → tower-wide          (handled als globaler Effekt in economy.ts maintenance-mul)
```

### Implementierungs-Stil
- Reguläre `SYNERGY_RULES`-Einträge für die "Range"-basierten Synergien.
- Der **boiler-room-Effekt** und der **parking-Effekt** sind tower-weit und werden in `economy.ts` / `happiness.ts` als spezielle Funktionen behandelt:
  - `globalUndergroundMaintMul(rooms)` → `0.85` wenn boiler-room existiert, sonst `1.0`
  - `parkingHappinessBonus(rooms)` → `Math.min(3, parkingCount) * 3` für Office/Condo-Personen

---

## Renderer / Atmosphäre

### `game-scene.ts` Änderungen

**Existing infrastructure I can lean on:**
- `groundWorld` rendert bereits Strata, Utility-Lines, Foundation-Pillars bis -200000 px Tiefe.
- Grid wird bereits `for (let f = -6; f <= floors; f++)` gezeichnet.
- Viewport-Bounds erlauben bereits Pan nach unten (siehe horizontScreenY = h*0.78).

**Was fehlt:**
1. **Korridor-Glow:** Untergrund-Räume bekommen einen warmen Lichtleck-Effekt unter der Decke (additive blend, gold/orange).
2. **Beleuchtung 24/7:** Untergrund-Räume zeigen IMMER lit-Windows (occupancy-driven), unabhängig vom Tag/Nacht-Zyklus.
3. **Side-Tunnel-Linien:** dezente horizontale Linien entlang Floor-Grenzen unter 0 (ähnlich wie U-Bahn-Tunnel-Wände).
4. **Hintergrund-Tönung:** Schon vorhanden via `groundWorld` strata. Optional: zusätzlicher *world-space* dunkler Layer hinter Untergrund-Räumen.
5. **Floor-Labels:** "-1", "-2" statt "1", "2" — mit anderer Farbe (kupfer statt gold).

### `room-renderer.ts` Änderungen
- Pro Untergrund-Raum: bespoke Innen-Motiv via neuer `drawUndergroundInterior(g, kind, ...)`-Funktion.
- Window-Color für Untergrund-Räume immer aktiv (kein dimming).

### Camera
- `MIN_FLOOR_VIEW = -6` (bisschen Buffer unter MIN_FLOOR).
- Vertikales Pan-Limit nach unten erweitern.

---

## Save-Migration v6 → v7

```ts
function migrateV6ToV7(data: GameState): GameState {
  return { ...data, schemaVersion: 7 };
}
```

Eigentlich keine Datenmigration nötig — neue Räume sind additiv, neue Floors sind leer. Wir bumpen die Version, damit ältere Clients (mit den alten Room-Type-Defs) Saves von neueren Clients nicht versehentlich öffnen.

`SAVE_SCHEMA_VERSION = 7` in `constants.ts`.
`createInitialState`: `schemaVersion: 7`.

---

## Implementierungs-Reihenfolge

### Phase A — Foundation (Block 1)
- [ ] `MIN_FLOOR = -4` in `constants.ts`
- [ ] `RoomSpec` erweitern (`requiresUnderground`, `forbidsUnderground`, `singleton`)
- [ ] `excavationMultiplier(floor)`-Funktion
- [ ] Save-Schema bump v6→v7
- [ ] `canPlaceRoom`-Check zentralisieren oder direkt in build-store

### Phase B — Räume + Daten (Block 2)
- [ ] 7 neue RoomKinds in `rooms.ts` definieren
- [ ] `ROOM_ECONOMY` Einträge
- [ ] `ROOM_CATEGORY` Einträge
- [ ] `WINDOW_COLOR` / `BODY_VARIANT` Einträge (room-renderer)
- [ ] `CAPACITY` / `VISITOR_KINDS` (für Speakeasy etc.)
- [ ] MiniStackMap `CategoryKey` Einträge
- [ ] `vibe.ts` Weights (für die Vibe-Berechnung)
- [ ] Build-Menu: DISPLAY/ICON/SHORT-Einträge

### Phase C — Synergien (Block 3)
- [ ] Chain `underground` zu `CHAIN_META`
- [ ] Synergy-Rules für storage, laundry, wine-cellar, workshop, speakeasy
- [ ] `globalUndergroundMaintMul()` + Integration in `computeIncomeForTick`
- [ ] `parkingHappinessBonus()` + Integration in `happiness.ts`

### Phase D — Tech-Tree (Block 4)
- [ ] `TechBranch`-Type erweitern um `"underground"`
- [ ] `TECH_BRANCH_META` Eintrag
- [ ] 8 Untergrund-Tech-Nodes
- [ ] Tests/Build durchlaufen

### Phase E — Renderer (Block 5)
- [ ] `drawUndergroundInterior` für 7 Räume in `room-renderer.ts`
- [ ] Korridor-Glow (additive Layer für Y < 0)
- [ ] Floor-Labels für negative Floors
- [ ] Boiler-Steam-Partikel (optional, falls Zeit)

### Phase F — UI Polish (Block 6)
- [ ] Build-Menu: "Untergrund"-Kategorie
- [ ] Build-Menu: Excavation-Kosten-Anzeige im Tooltip
- [ ] Ghost-Preview rot bei `forbidsUnderground` oben / `requiresUnderground` unten
- [ ] RoomDetail: Untergrund-Badge bei Räumen unter 0
- [ ] PersonDetail: "Tiefgarage"-Happiness-Faktor

### Phase G — Validation
- [ ] Alle Tests grün
- [ ] Build grün
- [ ] Manueller Smoke-Test (Browser)

---

## Risks & Mitigations

| Risk | Mitigation |
|---|---|
| Aufzug-Routing bricht bei negativen Floors | `elevator.ts` und `corridorPopulation()` durchschauen — wahrscheinlich verwenden sie bereits Floor-Indizes generisch. Falls nicht: `floor + offset` normalisieren oder explizit Bereich `MIN_FLOOR..MAX_FLOOR` durchlaufen. |
| Person-Sim bricht (Routinen erwarten Floor ≥ 0) | Gezielter Test: spawn person in condo, place workshop on -1, person muss nach -1 walken können. Falls Probleme: Fallback so, dass Untergrund-Räume sich wie normale Räume verhalten (Person fährt Aufzug runter). |
| Save-Migration bricht alte Saves | Sehr granular testen: leerer Save, mittelgrosser Save, Save mit allen bestehenden Räumen. |
| Visuelle Regression im Show-Room | Showroom hat eigene Skripte — neue Untergrund-Räume separat dort registrieren ODER Showroom akzeptiert kurzzeitig Lücken. |
| Performance: viele neue Polygone | Bench-Probe: 4 Etagen Untergrund voll bauen, FPS messen. |

---

## Open Questions

1. Soll **metro** nur Floor 0 oder auch Floor -1 erlauben? Vorschlag: in dieser Phase bei Floor 0 lassen (eine Sache nach der anderen). Folgephase: metro kann auf -1 platziert werden und gibt zusätzlichen Underground-Bonus.
2. Soll der Untergrund **in den Vibe** einfließen? Vorschlag: Speakeasy → Bohemian/Luxe (ja). Andere Räume neutral.
3. Brauchen wir **Untergrund-spezifische Events** (z.B. "Wasserschaden im Boiler-Room")? Vorschlag: erst in Phase 4.1 — Foundation muss erst stehen.

---

## Done-Definition

- 7 Räume baubar, jeder hat eindeutiges Visual.
- Aushub-Kosten sichtbar im Build-Menü.
- Mindestens 5 wirksame Synergien zwischen Untergrund + Oberfläche.
- Tech-Branch `untergrund` mit 8 Nodes voll spielbar.
- Speakeasy ist abends sichtbar belebt (warmer Glow, Personen-Avatare).
- Tiefgarage zeigt Auto-Silhouetten.
- Boiler-Room reduziert sichtbar Tower-Maintenance (HUD-Anzeige).
- Build + Test grün.
