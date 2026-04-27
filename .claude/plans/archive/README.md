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

Jeder Plan trägt im Header einen aktualisierten Status-Block mit Code-Pointern. Der Rest des Dokuments bleibt im ursprünglichen Zustand und ist **frozen-in-time** — wenn die Implementierung sich später weiterentwickelt, sind die Acceptance-Criteria und Open-Questions unter Umständen nicht mehr aktuell.
