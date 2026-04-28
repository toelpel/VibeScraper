# Sternenwechsel-Spürbarkeit (Fassaden-Effekte je Tier)

**Status:** Shipped (2026-04-28, mit "Reworked Facade-FX" 2026-04-28)
**Umfang:** M — neue Render-Layer pro Sternentier, animation-Hooks.

## Shipped summary
- `apps/web/src/pixi/facade-fx.ts` (~1150 Zeilen) implementiert alle Tier-Effekte:
  - **3★ Marquee** mit gold-pulsierenden Glühbirnen oberhalb der Lobby
  - **4★ Banner** auf Fahnenmasten neben der Lobby, vibe-getönt
  - **5★ Crown-Glow** als animierter Halo um die Spitze, plus nächtliche Lichter-Sequenz
- Tag/Nacht-aware Glow-Intensität.
- Toggle in `VisualOptionsHud.vue` über `useUiStore.facadeFx`.
- Aufgerufen aus `game-scene.ts`'s `redrawFrame`.

## Goal
Jeder Sterne-Aufstieg ändert sichtbar die Tower-Fassade: 2★ neutral, 3★ Marquee-Beleuchtung an Lobby + Eingangsband, 4★ Fahnenmasten + animierte Banner, 5★ Kuppel-Glow um die ganze Spitze + langsame Lichter-Sequenz.

## Why
Aktuell ist „Sternaufstieg" zwar mit Konfetti-Burst gefeiert, aber 30 s später sieht der Tower exakt gleich aus wie vorher. Das Original gibt jedem Tier einen optisch lesbaren Identitätswechsel — der Tower *altert* mit. Macht das Endgame-Pacing greifbarer und belohnt das Erreichen jedes Tiers über reine Quest-Mechanik hinaus.

## Scope
- Pro Tier ein Render-Hook in `game-scene.ts`:
  - **2★:** keine Änderung (Baseline).
  - **3★:** Marquee-Border um die Lobby-Front (gold-blinkende Glühbirnen-Reihe, ~10 Bulbs); subtile Eingangskante-Beleuchtung.
  - **4★:** Zwei Fahnenmasten neben der Lobby; auf jedem Mast ein animiertes Banner (Tower-Vibe-Farbe als Banner-Tint).
  - **5★:** Kuppel-Glow oben am höchsten Floor (warmer Halo, 60 s Pulse-Period); zusätzlich „Tower-Beleuchtung-Sequenz" einmal pro Sim-Nacht (Floors leuchten von oben nach unten zeitversetzt auf — 30 s Animation).
- 3D-Pfad analog: Marquee → Punktlicht-Reihe; Fahne → Cylinder + Plane mit Sin-Wave; Kuppel → Emissive-Sphere on top.
- Audio-Hook: kleines „Aufschaltgeräusch" je Tier-Wechsel — Marquee-Klick, Fahnen-Schwingen, Kuppel-Hum.
- Konfigurierbar: VisualOptions.facadeFx Toggle (default an).

## Technical approach
- **Lokalisierung:** alle Effekte hängen sich an die Tower-Footprint-Berechnung in `redrawFrame` (siehe `game-scene.ts`).
- **Marquee:** zusätzlicher Graphics-Pass mit ~10 Glühbirnen-Kreisen oberhalb der Lobby; Phase-versetztes sin-Glow.
- **Banner:** Pixi-Sprite oder Graphics-Polygon mit zeitabhängiger Punkt-Verschiebung. Vibe-Farbe aus `vibe.ts` ableiten.
- **Kuppel-Glow:** mehrere konzentrische Kreise mit additivem Blend, alpha-pulsiert.
- **Nacht-Lichter-Sequenz:** Hook in das bestehende `dayPhase`-System; bei Phase-Übergang `> 0.5 → < 0.5` (Tag→Nacht) für 5★ Tower einmaliger Lichter-Schalt-Effekt mit ~80 ms pro Floor.

## Acceptance
- Sterne-Aufstieg von 2→3 zeigt sofort die Marquee-Beleuchtung an der Lobby.
- 4★ → Fahnen erscheinen, animiert, Vibe-getönt.
- 5★ → Kuppel-Glow + nächtliche Lichter-Sequenz spielt.
- VisualOptions.facadeFx kann den ganzen Layer ausschalten.
- Performance: max. +0.5 ms pro Frame zusätzlich.

## Open questions
- Sollen Sterne-Effekte zusätzlich im News-Ticker beschrieben werden? („Dein Tower hat jetzt eine Marquee-Lobby"). Vorschlag: ja, ein Eintrag pro Tier-Up.
- Vibe-getönte Banner: welcher Wert hat Priorität wenn Vibe = neutral? Vorschlag: gold (default).
