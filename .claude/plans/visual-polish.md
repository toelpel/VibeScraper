# Plan: Visual-Polish & Wuseln (2026-Look)

## Status
Partially shipped (Tier 1 ✅ · Tier 2 ✅ · Tier 3+4 noch offen)

### Shipped pieces
- **Tier 1** komplett: Tenant-Pfade via `person-sim.ts` (echte Bewegung Raum→Aufzug→Raum), Aufzugstüren animieren mit 320 ms open/close + 900 ms hold, Raum-Interieur per `room-renderer.ts` und `room-3d-furniture.ts` für 12+ hero-Raumtypen.
- **Tier 2 — Bürgersteig & Fahrzeuge** (2026-04-28): `apps/web/src/pixi/street-life.ts`. Bis zu 7 Fußgänger und 3 Fahrzeuge gleichzeitig im World-Layer; Taxi (gold), regelmäßige Wagen, gelegentlich Notarzt mit Blaulicht. Headlight-Cone (additive Blend) und Taillights nur nachts. Vehicles fahren in zwei Spuren (rechts/links).

## Goal
Den aktuellen Look vom "guter Phase-2-Stand" auf "unambig 2026-Indie-Game" heben. Die Welt soll sich *bewohnt und in Bewegung* anfühlen, nicht wie ein statisches Diorama.

## Why
- Aktueller Stand ist sauber, aber lebensarm im Vergleich zu Dorfromantik / Townscaper / Mini Motorways
- Chris wertet Visuals hoch — ist eines der Haupt-Differenziatoren vom 1994er Original
- Animationen + Partikel + Ambient-Life = Screenshot-taugliche Momente, die man teilen will

## Scope

### Tier 1 — Tower-interne Animation
1. **Tenant-Pfade statt statischer Dots**
   - Aktuell: dots jittern leicht an fixen Y-Positionen
   - Neu: jeder Dot hat ein Ziel innerhalb des Raums (Schreibtisch, Counter, Bett) und bewegt sich dorthin
   - Gelegentlich: Dot verlässt Raum, läuft Lobby-Richtung, nimmt Aufzug, erscheint in einem anderen Raum
   - Liefert *visuellen Beweis* für Commute-Mechanik

2. **Elevator-Türen animieren**
   - An Stops: 200ms Door-Open (schwarze Lücke wird breiter), Passagier-Dot spawnt/despawnt, 200ms Door-Close
   - Kabine pausiert kurz am Stop

3. **Raum-Interieur pro Kind**
   - Restaurant: Tische + Stühle angedeutet
   - Cinema: Sitzreihen + Leinwand-Glow
   - Coworking: Schreibtisch-Cluster + Monitor-Glows
   - Condo: Sofa + Küchenzeile
   - Stilisiert, nicht realistisch — 2–5 Rects pro Raum
   - Alles bleibt in Pixi-Graphics (keine Textures nötig)

### Tier 2 — Ambient Life außerhalb des Towers
4. **Fußgänger-Layer am Bürgersteig**
   - 5–10 kleine Dots laufen rechts/links, unterschiedliche Geschwindigkeit, fade-in/out an Rand
   - Gelegentlich bleibt einer vor der Lobby stehen, betritt Tower (Dot verschwindet nach innen)

5. **Fahrzeuge**
   - Headlight-Scroll existiert schon im Start-Screen; ins Game-Scene ziehen
   - 2–3 Fahrzeuge gleichzeitig, verschiedene Lichtfarben (Taxi gelb, Bus warm)
   - Rare: Ambulanz / Polizei mit Blaulicht

6. **Hintergrund-Ambience**
   - Selten (~alle 2 Min) ein Flugzeug hoch am Himmel, blinkendes Licht
   - Vögel in der Abend-Dämmerung
   - Gelegentliche Sternschnuppe bei Nacht

### Tier 3 — Wetter & Tageszeit-Polish
7. **Schnee als Winter-Variante** (wenn Saisons erwogen werden)
   - Schneeflocken analog zu Rain, aber langsamer, taumelnd
   - Dach-Schnee-Accent

8. **Sonnenaufgangs-/Sonnenuntergangs-Ray-Pass**
   - Zwischen 06–08 h und 18–20 h: warmer diagonaler Gradient-Stripe über die Szene
   - Volumetric-Light-Fake via Pixi-Graphics (mehrere Rects mit Alpha-Falloff)

9. **Ambient-Sounds** (eng gekoppelt an Musik-System-Plan)
   - Regen-Layer beim Sturm
   - Gelegentliche Verkehrsgeräusche
   - Beschränken auf 2–3 Loop-Layers mit LR-Panning

### Tier 4 — UI-Micro-Interactions
10. **Button-Hover-Partikel**
    - Kleine Funken beim Hover auf Bau-Items
    - Nicht übertreiben — 3–5 Partikel

11. **HUD-Stat-Animationen**
    - Cash-Wert Count-up beim Quest-Reward (nicht schlagartig)
    - Pendelzeit-Farb-Transition via CSS-smooth

12. **Bau-Ghost verbessern**
    - Aktuelle gelber Umriss → Pulsierend + Farbwechsel rot wenn collides
    - Score-Preview: "+15 Rent · -3 Pendelzeit" bereits vor dem Klick als Floating-Text

## Technical approach

- **Alles Pixi-Graphics**: keine Texture-Assets nötig. Stil bleibt kohärent mit dem Rest der Szene.
- **Animationsmodell**: jeder animierte Entity hat `update(dtMs)`-Callback wie in `effects.ts`. Einheitlich. Macht Pausieren/Speed-Änderungen einfach.
- **Tenant-Dot-Pfade**: deterministisch per Raum-ID + Ziel-Index seed. Vermeidet Save-Desync.
- **LOD**: bei Zoom < 0.8 Innenräume weglassen (nur Fenster), bei Zoom > 1.5 volle Details. Performance bleibt konstant.
- **Modularer File-Split**:
  - `apps/web/src/pixi/anim/tenant-agents.ts`
  - `apps/web/src/pixi/anim/elevator-doors.ts`
  - `apps/web/src/pixi/anim/sidewalk-pedestrians.ts`
  - `apps/web/src/pixi/anim/vehicles.ts`
  - `apps/web/src/pixi/interior/*.ts` pro Raumkind
  - Game-Scene registriert sie zentral

## Acceptance criteria
- [ ] Tier 1 komplett: Dots bewegen sich in Richtungen, Türen animieren, mindestens 6 Raum-Kinds haben Interieur-Details
- [ ] Tier 2 komplett: Bürgersteig lebt, Fahrzeuge fahren
- [ ] Tier 3 mindestens Sonnenlicht-Rays; Schnee optional
- [ ] Tier 4 mindestens Ghost-Preview verbessert + HUD-Count-up für Cash
- [ ] Playtest-Critic-Durchlauf: Subjektives Urteil "fühlt sich wie ein 2026-Indie-Spiel an"
- [ ] Keine Performance-Regression (60 fps bei 30+ Räumen bleiben)

## Open questions
- **Performance-Budget** bei 50+ Räumen × 5 Dots + 8 Fußgänger + Wetter: sollte OK sein in Pixi v8 mit einem Graphics pro Layer, muss aber profiled werden
- **Animation-Style**: realistisch-smooth vs. stepped-pixel-feel (SimTower-Hommage). Vorschlag: smooth, aber Tenant-Dots bleiben leicht pixelig für Charakter
- **Audio-Ambience (Tier 3)** — eng mit Musik-Plan gekoppelt, am besten gemeinsam shippen
- **Tier-Priorisierung** — Tier 1 & 2 zuerst, Tier 3 & 4 als Feinschliff. Tier 2 könnte erste Pass sein weil es den Außenraum belebt, der aktuell am lebensärmsten ist

## Links
- Memory: [project_visual_bustle.md](../projects/f--Chris--Git-SimTowerVibe/memory/project_visual_bustle.md)
- Existierendes Effekte-System: `apps/web/src/pixi/effects.ts`
- Start-Screen-Ambience als Referenz: `apps/web/src/pixi/start-screen-scene.ts` (hat schon Headlights, Clouds, Parallax)
