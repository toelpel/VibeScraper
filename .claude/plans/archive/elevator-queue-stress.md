# Aufzugs-Schlangen-Stress-Visualisierung

**Status:** Shipped (2026-04-28)
**Umfang:** S — Erweiterung der bestehenden PersonSim-Render-Logik.

## Shipped summary
- `person-sim.ts` exportiert `getShaftPressure()` mit `id/shaftX/lowFloor/highFloor/waiting/byFloor`.
- `game-scene.ts`'s `redrawElevatorStress()` zeichnet je Schacht eine Halo + Edge-Ring je nach Wartenden:
  - 4–7: amber Soft-Halo
  - 8–11: oranger Halo + pulsierender Ring
  - 12+: roter Halo + animierte Schweißtropfen über der heaviest-loaded Floor
- Sustained-Overload-Toast: ≥ 8 Wartende für ≥ 5 Sim-Min triggert einen Warntoast „Aufzugsstau"; 30-Sim-Min-Cooldown pro Schacht.
- `onShaftCongestion` Callback in `GameSceneOptions` → TowerCanvas pushed Toast via `useToastStore`.
- Aura sitzt im World-Layer hinter den Tenant-Sprites, damit die Gold-Dots der Wartenden lesbar bleiben.

## Goal
Wenn an einem Aufzugsschacht mehr als 4 Personen warten, erscheint eine pulsierende rote Stress-Aura um den Schacht; ab 8 Wartenden zusätzlich ein Toast „Schlange am Aufzug Süd / Mitte / Nord". Damit wird das in Phase 3.2 implementierte SCAN-Routing visuell *spürbar*.

## Why
Phase 3.2 hat echte Aufzugs-Schlangen eingeführt — als Gold-Dots dargestellt — aber sie sind visuell zu zurückhaltend. Spieler:innen merken nicht, *dass* ihr Aufzug der Engpass ist. Im Original ist genau das das zentrale Late-Game-Problem: zu wenige / zu langsame Aufzüge → Tenants ziehen aus. Unser Modell rechnet das schon (Pendelzeit → Happiness), aber das *Lernen* fehlt.

## Scope
- Erweiterung in `person-sim.ts`: für jeden Aufzugsschacht zählen, wie viele Personen aktuell im State `waiting` sind.
- Render-Pass in `game-scene.ts` (oder direkt im PersonSim-Output):
  - 4–7 Wartende: orange-gelber Soft-Halo um den Shaft, alpha 0.25.
  - 8+ Wartende: roter Halo + pulsierender Ring, alpha 0.45 + sin-Pulse.
  - 12+ Wartende: zusätzlich animierte Schweißtropfen-Icons über den Wartenden.
- Toast-Trigger in `toasts.ts`: wenn ein Schacht über 5 Sim-Minuten konstant 8+ Wartende hat, einmaliger Warntoast „Schlange am Aufzug — neuen Schacht erwägen". Cool-down 30 Sim-Minuten pro Schacht.
- Optional: News-Ticker-Eintrag für extreme Stau-Episoden ("12 Personen warten am Mittel-Aufzug").

## Technical approach
- `person-sim.ts` exportiert bereits Schacht-Indizes intern; Erweiterung: pro Tick ein `Map<shaftKey, queueLength>` an `game-scene` als Read-API.
- Stress-Aura: einfacher zusätzlicher `Graphics`-Pass im World-Layer, alpha-pulsiert via `elapsed`.
- Toast-Cooldown: kleines Modul-Level-Map `lastToastTickByShaft`, Toast nur wenn `currentTick - lastToastTickByShaft.get(key) > 30`.
- Performance: O(shafts) pro Frame, harmlos.

## Acceptance
- Bei einem unterdimensionierten Aufzug während Pendelzeit ist die Stress-Aura visuell unübersehbar.
- Player kriegt nach 5 Min anhaltendem Stau eine Toast-Warnung — aber keinen Spam.
- Bei korrekt dimensionierten Aufzügen (Schlangen ≤ 4) keine Aura, kein Toast.
- Mood-Overlay (Plan #1) und Stress-Aura sind kombinierbar ohne visuelle Kollision.

## Open questions
- Soll die Stress-Aura auch im Density-Mode (Plan #3) erhalten bleiben? Vorschlag: ja, gerade dort wichtig.
- 3D-Pfad analog umsetzen oder nur 2D? Vorschlag: 2D zuerst, 3D nachziehen wenn Plan steht.
