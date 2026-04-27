# 3D-Modus Architektur (opt-in, parallel zur 2D-Engine)

## Status
**Shipped** (Phase 2.6, 2026-04). Three.js lazy-geladen, Floor-Lock-Plane + OrbitControls, 3D-Möbel pro Raum-Kind, day/night Skybox + Sun-Arc, Visual-Options-Toggle. Code: `apps/web/src/three/tower-3d.ts`, `apps/web/src/three/room-3d-furniture.ts`, `apps/web/src/components/Mode3DCanvas.vue`.

---

Ziel: drehbarer 3D-Turm als Toggle. Pixi-Szene bleibt unangetastet und Default. Beide Renderer lesen denselben `GameState`.

## 1. Engine-Wahl: **Three.js r170+**

**Empfehlung: Three.js**, lazy-geladen.

- **Three.js** ist 2026 weiterhin die de-facto Wahl fuer Browser-3D mit groesster Community, kleinstem Tree-shaken Bundle (~150 KB gz Core, +30-50 KB fuer EffectComposer/CSM/Loader). Modular, perfekt fuer ~200 InstancedMesh-Boxen + dynamisches Licht. WebGPU-Renderer ist seit r160 stable als opt-in -> wir starten WebGL2, schalten WebGPU spaeter per Feature-Flag ohne API-Bruch.
- **Babylon.js** verworfen: 800 KB-1 MB Bundle, "Engine"-Ansatz mit eigenem Scene-Graph zwingt uns in deren ECS, was dem schlanken Pinia-Store widerspricht. Staerken (Physik, Audio) brauchen wir nicht.
- **PlayCanvas** verworfen: Editor-zentriert, Open-Source-Engine ohne Editor verliert ihren USP, Bundle vergleichbar zu Babylon.
- **WebGPU-direkt** verworfen: zu hohes Risiko fuer ein Solo-Hobbyprojekt (Shader, Pipeline, Resource-Binding selbst schreiben). Three.js abstrahiert das, ohne uns zu blockieren wenn wir spaeter wechseln.

Bundle-Strategie: `apps/web/src/three/` als eigener Vite-Chunk, dynamic `import()` erst bei Toggle "3D-Modus aktivieren". Lighthouse-Initial bleibt 2D-only.

## 2. 3D-Build-Mode UX

Drei Patterns, Empfehlung **A + C kombiniert**:

- **A. Floor-Lock-Plane (Empfehlung als Default).** Ausgewaehlte Etage bekommt eine semi-transparente Build-Plane (XZ-Plane bei festem Y). Raycaster -> nur diese Plane. Cursor snappt auf Grid-Cell. Floor-Wechsel via Scrollrad+Shift, Q/E oder seitlichem Floor-Strip in der HUD. Loest "welche Etage meinst du?" sofort.
- **B. Free-Raycast auf Tower-Hull.** Klick auf bestehende Raumflaechen - neuer Raum snappt adjacent. Intuitiv, aber bei leerem Turm unbrauchbar -> nur als Sekundaer-Modus.
- **C. Orbit-Target = aktive Etage.** Kamera-Pivot folgt der gewaehlten Build-Plane. Drehung kreist um diese Etage statt um den Ursprung. Macht Tiefen-Mapping intuitiv weil das Auge weiss wo "unten" ist.

Ghost-Preview: gleiche Geometry wie real, mit Emissive-Tint (gruen=ok / rot=Konflikt) und 30% Opacity. **Kein** alpha-blended Wireframe (sieht 1998er aus).

Townscaper macht im Kern A+C: ein impliziter Grund-Slab, Klick erweitert. Mini Motorways nutzt eine festgenagelte iso-Kamera mit Snap-Grid - haben wir Anleihen genommen aber wir brauchen Drehung also bleibt A+C.

## 3. Save-State: **opt-in `z`, kein Breaking Change heute**

`PlacedRoom.z?: number` als optional Feld, default `0`. Begruendung:

- Keine Migration noetig (Phase 1 Saves bleiben gueltig). `schemaVersion` von 1 auf 2 nur wenn der erste Raum mit `z !== 0` platziert wird - dann lazy-migrieren wir alle alten Raeume zu `z: 0`.
- 3D-Renderer behandelt `z ?? 0` einheitlich. 2D-Renderer ignoriert `z` (zeigt einfach alle Tiefen uebereinander - akzeptabel als "Cross-Section-Shadow", ggf. Tiefen-Layer mit Alpha staffeln).
- Tower-Tiefe (z-axis) sollte feste Cells haben (z.B. 4 Slots tief wie SimTower-Cross-Section + erweitert). `z: 0` = Front, `z: 3` = Hinten. In `constants.ts` ein `TOWER_DEPTH = 4` ergaenzen.
- Falls spaeter Pflicht-Feld noetig: Standard-Migration `room.z ??= 0` ist trivial.

Schmerzminimum: **heute additiv**, morgen optional bumpen.

## 4. Lighting + Atmosphere

Cosy-but-modern Setup, mobile-tauglich:

- **HDRI Environment** (kleine 1k EXR/HDR, ~200 KB) fuer IBL via `PMREMGenerator`. Gibt sofort den Townscaper-Glow auf Box-Materialien ohne teure GI.
- **1 DirectionalLight** = Sonne, gekoppelt an den day/night-Zyklus aus Phase 1. Farbe interpoliert Palette (`#f5c451` -> `#27528a`).
- **Schatten:** **PCFSoftShadowMap**, Aufloesung 2048 desktop / 1024 mobile, **eine** Shadow-Cascade. CSM (Cascaded Shadow Maps) erst wenn Tower > 50 Floors sichtbar Aliasing zeigt. Schatten-Frustum dynamisch um sichtbare Floors clampen.
- **AmbientLight + HemisphereLight** als billiger Fill (Sky/Ground-Tint aus Palette).
- **Postprocessing minimal:** nur Bloom (low threshold) auf Emissive-Fenster -> liefert die "lit windows at night"-Magie. SSAO/SSR weglassen, kostet zu viel. Optional `OutputPass` mit ACESFilmic Tonemapping.
- **Materials:** `MeshStandardMaterial` mit niedriger Metalness, mittlere Roughness. Fenster = separates Material mit `emissiveMap` flackernd.
- **Performance:** alle Raeume eines `RoomKind` als **InstancedMesh** -> 200 Boxen sind 1 Drawcall pro Kind. `frustumCulled = true`. Pixel-Ratio cap auf 1.5 mobile.

Reicht fuer 2026er Look ohne dass ein iPhone 13 schwitzt.
