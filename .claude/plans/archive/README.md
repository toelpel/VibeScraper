# Archivierte Pläne

Hier liegen Pläne, deren Scope **shipped** ist (oder durch einen anderen, gleichwertigen Ansatz im Code abgedeckt wurde). Sie bleiben als historische Referenz erhalten — nützlich, um nachzulesen *warum* etwas so gebaut wurde, und welche Open-Questions damals abgewogen wurden.

| Plan | Geshipped in | Code-Anker |
|------|--------------|------------|
| [Tech-Tree](tech-tree.md) | Phase 3.1 | `packages/shared/src/tech-tree.ts`, `apps/web/src/components/TechTreePanel.vue` |
| [3D-Modus Architektur](3d-mode-architecture.md) | Phase 2.6 | `apps/web/src/three/tower-3d.ts`, `room-3d-furniture.ts`, `Mode3DCanvas.vue` |
| [Mood-Overlay](mood-overlay.md) | 2026-04 | `redrawMoodOverlay()` in `game-scene.ts`, `roomMeanHappiness()` in `happiness.ts` |
| [Icon-Build-Toolbar](icon-build-toolbar.md) | 2026-04 | `apps/web/src/components/BuildMenu.vue` (Grid + ICON-Map) |
| [Tenant Happiness & Retention](tenant-happiness-and-retention.md) | Phase 2.8 + Phase 3 | `packages/shared/src/happiness.ts` |
| [Musik-System](music-system.md) | Phase 3 (procedural-Synth statt MP3) | `apps/web/src/audio/audio-engine.ts`, `stores/audio.ts`, `AudioToggle.vue` |
| [Synergie-Ketten](synergy-chains.md) | shipped | `packages/shared/src/synergies.ts` |
| [Demand-UI](demand-ui.md) | shipped | `packages/shared/src/demand.ts`, `apps/web/src/components/DemandHud.vue` |
| [Cathedral + Hochzeit](cathedral-and-wedding-win.md) | 2026-04-28 | `packages/shared/src/wedding.ts`, `apps/web/src/components/EndgameModal.vue` |
| [Sterne-Fassaden-FX](star-tier-facade-effects.md) | 2026-04-28 | `apps/web/src/pixi/facade-fx.ts`, Toggle in `VisualOptionsHud.vue` |
| [Mini-Stack-Map](mini-stack-map.md) | 2026-04-28 | `apps/web/src/components/MiniStackMap.vue`, `onCameraView` in `game-scene.ts` |
| [Zoom-Out Tenant-Dots](zoomed-out-tenant-dots.md) | 2026-04-28 | `drawAvatar` LOD-Crossfade in `apps/web/src/pixi/person-sim.ts` |
| [Aufzugs-Stress-Aura](elevator-queue-stress.md) | 2026-04-28 | `redrawElevatorStress` in `game-scene.ts`, `getShaftPressure` in `person-sim.ts` |
| [Maskottchen CoBi](mascot-cobi.md) | 2026-04-28 | `apps/web/src/components/MascotPanel.vue` (Charakter "Mira") |
| [Photo Mode & Memories](photo-mode-and-memories.md) | 2026-04-28 | `apps/web/src/components/PhotoMode.vue`, `AlbumPanel.vue`, `apps/web/src/lib/capture.ts`, `stores/photo.ts`, Save-Migration v4→v5 |
| [Stack-Dichte-Modus](stack-density-mode.md) | 2026-04-28 | `drawRoomBlock` in `apps/web/src/pixi/room-renderer.ts`, `isDensityModeActive` + LOD-Flip im `game-scene.ts`, `densityMode`-Toggle in `VisualOptionsHud.vue`, `MiniStackMap` blendet sich auto-aus |
| [Rival-Skyline](rival-skyline.md) | 2026-04-28 | `packages/shared/src/rivals.ts`, `apps/web/src/pixi/skyline-rivals.ts`, `RivalsPanel.vue`, `maybeTriggerRivalEvent` in `events.ts`, Metropolis-View (Shift+M) in `apps/web/src/pixi/game-scene.ts` |
| [Saisons & Kalender](seasons-and-calendar.md) | 2026-04-28 | `packages/shared/src/time.ts` (Season/Month/Day/Holiday + seasonRentMultiplier), `season-particles.ts`, SEASON_SKY in `game-scene.ts`, `seasonWeightBias` in `events.ts`, 3 saisonale Quests (`festive-rooftop`, `winter-warmth`, `shadow-night-peak`) in `quests.ts` |

Jeder Plan trägt im Header einen aktualisierten Status-Block mit Code-Pointern. Der Rest des Dokuments bleibt im ursprünglichen Zustand und ist **frozen-in-time** — wenn die Implementierung sich später weiterentwickelt, sind die Acceptance-Criteria und Open-Questions unter Umständen nicht mehr aktuell.
