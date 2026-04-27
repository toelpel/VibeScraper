# Underground-Etagen (Tiefgarage + Metro)

**Status:** Not started
**Umfang:** L — neuer Floor-Index-Bereich, neue Räume, Save-Migration, Renderer-Anpassung.

## Goal
Negative Etagen-Indices (`-1`, `-2`, `-3`) als baubare Tiefgeschosse einführen, plus zwei thematische Räume: `parking` (Tiefgarage) und `metro-station` (U-Bahn-Anschluss). Beide geben mechanische Boni und visualisieren das Original-SimTower-Stockwerk-Underground.

## Why
SimTower-Spieler:innen erinnern sich vor allem an *zwei* Wahrzeichen ihres Towers: Cathedral oben, Parkhaus + U-Bahn unten. Wir haben Cathedral als Plan separat. Underground fehlt strukturell — der Boden ist eine harte Mauer. Damit verlieren wir nicht nur Charme, sondern auch ein zentrales Pendelzeit-Lever (Metro-Anschluss verkürzt Commute *aller* externen Employees signifikant).

## Scope
- Grid erweitern: Floor-Bereich `-3 .. 80` statt `0 .. 80`.
- Zwei neue Raumtypen in `ROOM_SPECS`:
  - `parking`: 4×1, $35.000, nur auf negativen Floors, Happiness +3 für Office/Condo-Bewohner pro Tower-weiter Stellplatz-Anzahl (capped).
  - `metro-station`: 6×1, $180.000, nur auf Floor `-1` und nur eine Instanz, reduziert effektive `commute`-Kosten externer Employees um 25 %.
- Renderer:
  - `game-scene.ts` Grid bis Floor `-3` zeichnen, dunklere Tönung unterhalb Y=0.
  - `room-renderer.ts` Bespoke-Motive: Parking = Auto-Silhouetten + gelbe Stellplatz-Linien; Metro = Bahnsteig + Schiene + animierte Wagons (alle ~30 s).
  - 3D-Pfad: `room-3d-furniture.ts` analog (Auto-Boxes, Tunnel-Geometrie).
- Bau-Validierung: `parking` nur Floor < 0; `metro-station` nur Floor `-1` und Single-Instance.
- Elevator-Pfad: Aufzugsschächte dürfen ins Negative gebaut werden, brauchen Lobby-Anschluss.
- `commute.ts` + `elevator.ts`: Metro-Discount-Logik in `corridorPopulation` / Per-Floor-Cost berücksichtigen.
- Save-Migration v3 → v4: bestehende Saves bekommen leeres Underground; keine Datenverluste.
- Bau-Menü: neue Kategorie „Untergrund" oder Eingliederung unter „Transport".
- Build-Constraint UI: Ghost-Preview wird rot, wenn `parking` oberirdisch versucht wird.

## Technical approach
- **Constants:** in `constants.ts` `MIN_FLOOR = -3` ergänzen, alle Stellen anfassen, die hartcodiert `floor >= 0` checken (`ROOM_SPECS`-Validation, ghost preview, screenToCell).
- **Spec-Erweiterung:** `RoomSpec.requiresUnderground?: boolean`, `RoomSpec.singleton?: boolean`.
- **Validation:** zentrale Funktion `canPlaceRoom(state, kind, floor, x): { ok: boolean; reason?: string }` in `grid.ts`, alle Aufrufer migrieren.
- **Migration:** `migrateSaveV3toV4` ergänzt nur `// nichts zu tun, neue Floors sind leer`. Schema-Bump dokumentieren.
- **Skill:** `/save-migration` zur korrekten Bump-Anleitung verwenden.
- **3D-Mode:** `tower-3d.ts` Floor-Plane bis -3 erweitern, Skybox-Boden abdunkeln.

## Acceptance
- Spieler können Aufzüge und Parking auf Floor `-1` bis `-3` bauen.
- Metro-Station auf `-1` baubar, nur eine Instanz erlaubt.
- Office-Tenants mit Parking im Tower zeigen explizit „Tiefgarage" als Happiness-Faktor in PersonDetail.
- Externe Employees zeigen geringeren Pendelzeit-Wert nach Metro-Bau.
- Bestehende Saves laden ohne Fehler, keine Räume verloren.
- 3D- und 2D-View rendern den Underground korrekt.

## Open questions
- Soll Parking auch auf Floor 0 oder höher als Aboveground-Variante (kleines Park-Deck) baubar sein? Vorschlag: nein, simpler scope.
- Metro-Geräusche → Audio-Engine: kurzer „Whoosh" alle 30 s nur wenn Metro existiert? Phase 2 davon.
- Mehrere Metro-Stationen für sehr große Türme erlauben? Vorschlag: erst wenn Player es einfordert.
