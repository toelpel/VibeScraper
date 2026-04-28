# Plan: Seasons & Calendar

## Status
**Shipped** (2026-04-28) — Sim-Calendar + Saison-Visuals + Feiertage + Sky-Palette + saisonale Wetter + 3 saisonale Quests live.

### Shipped pieces
- `packages/shared/src/time.ts` erweitert: `Season`, `getSeason`, `monthOfYear`, `dayOfMonth`, `yearIndex`, `MONTH_LABELS_DE`, `SEASON_LABELS_DE`, `SEASON_ICONS`, `getHoliday`, `seasonRentMultiplier`. 12 Monate × 30 Tage = 360-Tag-Sim-Jahr.
- `packages/shared/src/economy.ts` `computeIncomeForTick` wendet `seasonRentMultiplier` per Raumtyp an: Sommer favorisiert Rooftop/Cafe/Restaurant; Winter Cinema/Cafe/Library; Frühling/Herbst kleinere Swings.
- `apps/web/src/pixi/season-particles.ts` neu: stage-fixed Schneeflocken (Winter, ~80 particles), fallendes Laub (Herbst, ~24, mit Rotation), Kirschblüten-Petalen (Spring, ~30, 5-Petal-Shape).
- `ClockHud.vue` zeigt jetzt Monat + Tag + Saison-Icon und Holiday-Badge mit Pulse-Animation.
- 7 kuratierte Feiertage (Neujahr, Blütentag, Mittsommer, Erntefest, Schattennacht, Lichterfest, Silvester); Toast bei Holiday-Start; Mittsommer/Silvester/Neujahr triggern automatisch Skyline-Feuerwerk via `fx.celebrateBig`.
- **2026-04-28 Iteration 2**: `apps/web/src/pixi/game-scene.ts` `SEASON_SKY` Palette pro Saison (Spring: pale-rose-pink, Summer: warm-blue+amber, Autumn: blue-violet+copper (default), Winter: steel-blue+lavender). `retintForDay(phase, season)` interpoliert Top→Horizon-Bands aus den Saison-Anchors und tönt das Horizon-Glow entsprechend. Saison-Wechsel triggert Re-Tint sofort über `lastSeason`-Tracker.
- **2026-04-28**: `packages/shared/src/events.ts` `seasonWeightBias(kind, season)` shapt Wetter-Probabilities: heatwave nur Sommer (×1.6, sonst 0), storm Herbst-heavy (×1.6) / Winter ×1.3, blackouts +25% in Sommer/Winter (Grid-Stress), flu-outbreak Winter ×1.6, food-festival Herbst ×1.4, weekend-tourism Sommer ×1.5, art-night Winter ×1.3.

### Final pieces (2026-04-28 cont.)
- **3 saisonale Quests** in `packages/shared/src/quests.ts` mit drei neuen `QuestCondition`-Varianten (`room-in-season`, `room-count-in-season`, `rooms-on-date`):
  - `festive-rooftop` ($250k + 3 TP) — Rooftop-Bar im Sommer eröffnen.
  - `winter-warmth` ($200k + 2 TP) — 2 Cafés im Winter halten.
  - `shadow-night-peak` ($300k + 3 TP) — Kino + Party-Hall offen am 8/30 (Schattennacht).
- `isQuestComplete` und `questProgress` lesen `getSeason(state.tick)` / `monthOfYear` / `dayOfMonth` ab — pure functions, keine Save-Migration nötig.
- Save-Schema: keine Bumps nötig, alles aus `tick` abgeleitet.

## Goal
Das Spielerlebnis bekommt einen **Jahres-Rhythmus**. Frühling / Sommer / Herbst / Winter cyclen sichtbar durch, jede Saison verändert Visuals, Economy und Events. Ergänzt mit Werktag/Wochenende-Unterscheidung und einigen **Feiertagen** als Mikro-Events.

## Why
- Der Day/Night-Zyklus ist schön, aber nach 5 Min repetitiv — ein Jahr-Zyklus gibt jedem Sim-Tag eigenen Charakter
- Spieler rushen nicht mehr nur durch — sie warten gezielt auf Sommer (Rooftop-Bar-Boom), auf Weihnachten (Shop-Peak), auf Halloween (Cinema-Rausch)
- Visueller Payoff ist riesig: Schnee, Laub, Sommerhitze-Flimmern, Weihnachtslichter an den Fenstern — alles *Screenshots, die man teilen will*
- Passt perfekt zum 2026-Indie-Vibe (vgl. Dorfromantik-Saison-Quests, Stardew-Valley-Kalender)

## Scope

### Sim-Calendar
- `packages/shared/src/calendar.ts`
  - Neues Konzept: 1 Sim-Monat = 30 Sim-Tage = 30 × 1440 Ticks
  - 1 Sim-Jahr = 12 Monate
  - `getSeason(tick): "spring" | "summer" | "autumn" | "winter"`
  - `getWeekday(tick): 0..6` (0 = Montag, 6 = Sonntag)
  - `getMonth(tick): 0..11`
  - `getDayOfMonth(tick): 1..30`
  - `isHoliday(tick): Holiday | null`

### Saison-Konfiguration
Jede Saison definiert:
- **Sky-Palette-Override** für den Day/Night-Scene-Renderer (Sommer: wärmer am Horizont; Winter: kühler, blauer)
- **Wetterwahrscheinlichkeiten**:
  - Winter: 20% Schnee-Chance, 10% Sturm
  - Herbst: 25% Sturm, 10% Nebel (neues Wetter)
  - Sommer: 15% Hitzewelle
  - Frühling: 15% Sturm, sonst klar
- **Economy-Modifiers** per Raum-Kind:
  - Sommer: `rooftop-bar`, `restaurant` +20%, `cinema` -15%
  - Winter: `cinema`, `cafe`, `restaurant` +15%
  - Herbst: alles +5% (Goldene Jahreszeit)
  - Frühling: neutral
- **Saison-spezifische Events**: Sommer kann "Heatwave" + "Festival-on-the-plaza" triggern, Winter "Blackout-cold-snap" usw.

### Feiertage
- 8–10 Mikro-Events verteilt über das Jahr:
  - **Neujahr** (Jan 1) → Firework-Partikel am Himmel, Bars +40% Income für 24h
  - **Valentinstag** (Feb 14) → Condos / Restaurants Boost, Named-Tenant-Paar-Story
  - **St. Patrick's** (Mar 17) → Pubs boomen (wir haben keinen, aber Restaurant triggers)
  - **Earth Day** (Apr 22) → Eco-Rooms Boost
  - **Sommersonnenwende** (Jun 21) → Rooftop-Garden + Bar +60%
  - **Halloween** (Oct 31) → Cinema / Party-Hall Boost, Cathedral unheimlich-beleuchtet
  - **Black Friday** (Nov 4. Freitag) → Shops +80%, Queueschlangen im Bürgersteig
  - **Weihnachten** (Dec 24–26) → Alle Fenster haben Lichterketten, Cathedral-Stinger
  - **Silvester** (Dec 31) → Party-Hall Boost, Mitternachts-Feuerwerk
- Jeder Feiertag ist ein `WorldEvent` mit `kind: "holiday"` + `holiday: HolidayId` — fließt durch bestehendes Event-System

### Werktag/Wochenende
- `isActiveHours()` in `economy.ts` berücksichtigt Wochentag
- Büros: Mo–Fr `rent * 1.0`, Sa/So `rent * 0.15` (Shutdown)
- Condos: unverändert
- Metro: Mo–Fr Rush-Hour-Boost, Sa/So flacher
- Restaurants / Shops: Sa/So +25% (Wochenend-Shopper)
- Cinema / Party-Hall: Sa/So +40%

### Visuelle Saison-Effekte (game-scene)
- **Winter**: Schneeflocken-Layer (analog zu Rain, langsamer, taumelnder); Schnee-Akzent auf Raum-Dächern und Bürgersteig; Fenster bekommen Warmlicht-Boost
- **Herbst**: Orange-gelber Blätterfall-Partikel vor dem Tower; Horizont wärmer orange
- **Sommer**: Heat-Shimmer-Overlay (bestehend) stärker; Sonne größer + heller; Leute-Dots tragen andere Farben
- **Frühling**: Pink/weißer Blütenblatt-Fall (Kirschblüten-Vibe); klarer Himmel
- Übergänge: Saison-Wechsel als 2-Sek-Blend-Animation in der Szene

### HUD-Integration
- Neue Zeile im Clock-HUD: nicht nur "Tag 1 · 00:37" sondern "13. Juni · Sommer · Mittwoch"
- Wenn Feiertag aktiv: kleines Icon am Datum (🎃 🎄 💕 🎆)

### Quest-Ergänzung
- 3–5 saisonale Quests ergänzen:
  - "Festive Rooftop" — halte eine Rooftop-Bar im Sommer 3 Tage lang voll
  - "Winter Warmth" — baue 2 Cafés vor Weihnachten
  - "Halloween-Peak" — 1 Kino + 1 Party-Hall beide gleichzeitig aktiv am 31. Okt

### Save-Schema
- Save-Version bumpen auf v3 via `/save-migration`-Skill
- `GameState.tick` reicht — alle Saison-Funktionen sind pure von tick
- Keine neuen Felder nötig, nur Validierung dass tick ein plausibles Jahr beschreibt

## Technical approach

**Saison-als-pure-Function**: Keine State-Pollution — alle saisonalen Werte leiten sich vom tick ab. Das hält Saves klein und Replay deterministisch.

**Renderer-Hooks**: Game-Scene hat schon `retintForDay(phase)`. Erweitern auf `retintForSeasonAndDay(season, phase)`. Saison-Visuals werden als neue Ticker-Layer eingeführt (`snow`, `leaves`, `blossoms`), die je nach Saison an/abgeschaltet werden.

**Event-Integration**: Feiertage triggern *nicht* via `maybeTriggerEvent`, sondern werden **deterministisch** beim Ticken gespawnt wenn `isHoliday(tick)` wahr wird und noch kein aktives Holiday-Event existiert. Regular Events (blackout etc.) sind weiterhin stochastisch.

**Performance**: Saison-Wechsel alle 30 Sim-Tage = 30 × 1440 = 43200 Ticks. Cache aktive Saison + re-evaluate nur wenn sich ändert.

## Acceptance criteria
- [ ] `calendar.ts` mit Season / Weekday / Month / Holiday-Detection
- [ ] Rendering wechselt sichtbar zwischen den 4 Saisons (mind. Sky-Palette + 1 signature Partikel-Layer)
- [ ] Economy respektiert Saison + Wochenende
- [ ] Mindestens 5 Feiertage mit spürbaren Effekten
- [ ] HUD zeigt Datum, Saison, Wochentag
- [ ] 3 saisonale Quests landen
- [ ] Save-Migration v2→v3 (falls v2 aus Tech-Tree existiert) passt
- [ ] Playtest-Critic-Check: "Fühlt sich jeder Sim-Tag anders an?"

## Open questions
- **Sim-Jahr-Länge**: 12 × 30 Tage = 360 Sim-Tage = zu lang bei 1× Speed (360 × 24 h × 60 min × 0.5s/tick = 75 h echt). Soll ich Sim-Zeit strecken? Vorschlag: realistic bleibt, dafür läuft man normal auf 3× oder 9× — die klassischen Sims machen's genauso.
- **Religion/Kultur-Neutralität**: Weihnachten + Halloween = westlich-zentriert. Mit "Winterlichter-Fest" / "Schattenfest" benennen? Vorschlag: behalten wie ist, kulturelle Vielfalt durch weitere Feiertage ergänzen (Diwali, Neujahr-Mondkalender) in späterem Pass.
- **Ramp-up**: Soll Jahr 1 "schwach" starten (wenige Events), Jahr 5 "reich" (alle Feiertage, Special-Scripts)? Vorschlag: alles ab Tag 1 verfügbar, Simplicity wins.
- **UI-Button zum Fast-Forward zur nächsten Saison**: QoL oder Cheat? Vorschlag: Nein — Saisons sollen gelebt werden.

## Links
- Memory: [project_visual_bustle.md](../projects/f--Chris--Git-SimTowerVibe/memory/project_visual_bustle.md)
- Existierendes Wetter: `apps/web/src/pixi/game-scene.ts` → Storm / Heatwave
- Existierender Day/Night: `dayPhase()` in game-scene.ts
- Event-System: `packages/shared/src/events.ts`
