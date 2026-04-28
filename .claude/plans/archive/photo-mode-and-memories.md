# Plan: Photo Mode & Memory Album

## Status
**Shipped** (2026-04-28 · Iteration 1: K-Toggle + Erinnerungen-Album + Auto-Memory-Hooks + Save-Migration v4→v5)

### Shipped pieces
- `packages/shared/src/game-state.ts`: `MemoryEntry` Type, `memories?: MemoryEntry[]` auf GameState, `MEMORY_CAP = 24`, `pushMemory()` Helper mit FIFO-Eviction (pinned-protect).
- `packages/shared/src/save-io.ts`: Schema bumpt v4→v5 inkl. `migrateV4ToV5` (initialisiert leere `memories: []`).
- `packages/shared/src/constants.ts`: `SAVE_SCHEMA_VERSION = 5`.
- `apps/web/src/lib/capture.ts` neu: `downscaleDataUrl` (480×270 JPEG, q 0.78 → ~50 KB), `stampFrame` (Art-Deco Stamp band: VIBESCRAPER-Brand links, Tower-Name + ★-Reihe + Vibe-Pill rechts, Datums-Zeile), `downloadDataUrl`, `formatStampDate`.
- `apps/web/src/pixi/game-scene.ts`: `captureFrame()` API auf GameScene exposed (`app.renderer.extract.base64({target: app.stage, format: "png"})`).
- `apps/web/src/stores/photo.ts` neu: Pinia store, `setCapture()` Bridge zur Pixi-Szene, `shutter()` (manueller Auslöser → Stamp + JPEG-Thumb in Album + PNG-Download), `autoMemory()` (silent capture für Game-Events), `lightboxId` für Album-Modal.
- `apps/web/src/stores/ui.ts`: `photoModeActive` ref + `togglePhotoMode/exitPhotoMode`, `showAlbum` ref + `toggleAlbum/closeAlbum`.
- `apps/web/src/components/PhotoMode.vue` neu: Cinematic-Bars top+bottom, Polaroid-Frame mit Eck-Ornamenten, zentrierter Shutter-Button (ring + dot), Tower-Name + Sterne + Vibe + Datum-Zeile als On-Screen-Stamp, Hint-Bar mit K/Space/Esc-Hints.
- `apps/web/src/components/AlbumPanel.vue` neu: Grid-Layout mit auto-fill 220 px Thumbs, Pinned-Highlight, 16:9 cover, Lightbox-Modal mit Download/Löschen/Schliessen-Actions, Right-Click → Löschen (mit confirm).
- `apps/web/src/styles/main.css`: `body.photo-mode-active` Klasse fadet alle `.app-shell > *` ausser Canvas/Photo-Mode-Overlay auf opacity 0 (380 ms Transition).
- `apps/web/src/screens/GameScreen.vue`: Auto-Memory-Watch auf `state.stars` (pinned), `state.completedAt` (pinned wedding), `state.completedQuests.length` (unpinned). Globaler Key-Handler für L (Album toggle) und Skip-on-photo-active (PhotoMode hat eigenen Key-Listener für K/Space/Esc).
- `apps/web/src/components/ActionRail.vue`: Neuer "Erinnerungen"-Button mit Memory-Count-Badge und L-Tooltip.
- `apps/web/src/components/HelpModal.vue`: K/L-Shortcuts dokumentiert.
- `apps/web/src/components/TowerCanvas.vue`: bridges `scene.captureFrame()` → `photo.setCapture()` on mount, `photo.setCapture(null)` on unmount.

## Goal
Ein **Photo Mode** (Taste `K`) mit versteckter UI und freier Kamera, plus eine automatisch kuratierte **Erinnerungen-Album**, die das Spiel an Schlüsselmomenten selbst anlegt — ein Portfolio eurer Towers, das sich lesen lässt wie ein Fotoalbum.

## Why
- **Emotionales Investment** — wenn das Spiel mir automatisch den Moment meines ersten 5★-Sterns oder der Cathedral-Eröffnung einrahmt und archiviert, hänge ich an meinem Tower
- **Shareability** — Screenshots sind der organischste Marketing-Hebel für Indie-Spiele. Ein Photo Mode mit hübschem Frame hat Wiedererkennungswert
- **2026-Feature**: keins der klassischen Sims hat das, moderne Spiele (Ghost of Tsushima, No Man's Sky, Horizon) zeigen, dass Photo Mode erstklassiger First-Class-Feature ist
- Bildet die Grundlage für spätere Social-Features (Tower-Sharing, Leaderboard-Screenshots)

## Scope

### Photo Mode
- Eintritt via `K` (Tastenkürzel in HelpModal ergänzen)
- Exit via `K` erneut oder `Esc`
- Wirkung:
  - **UI fadet auf `opacity: 0`** (HUD, Build-Menü, Panels, News-Ticker) — 400ms
  - Clock pausiert automatisch
  - Kamera-Controls bleiben aktiv (pan / zoom)
  - Optional: Buchstaben-Key `V` toggelt Vignette, `G` toggelt Grain, `N` togglet Nachthimmel-Override (praktisch zum Schönfotografieren)
  - Eigener Shutter-Button (unten-mittig): Capture-Icon → PNG-Download
  - Eigener Info-Toggle: Stamp mit Tower-Name, Datum, Star-Rating bottom-right on/off

### Capture-Pipeline
- `apps/web/src/lib/capture.ts`
  - Greift direkt auf die Pixi-Canvas + overlayed DOM-Elemente zu
  - Nutzt `html-to-image` oder direkt `canvas.toDataURL("image/png")` für den Pixi-Canvas
  - Für den Stamp (Tower-Name-Overlay) rendern wir im letzten Schritt via OffscreenCanvas
  - Deckt Copy-to-clipboard + Download-Link-Prompt
- Auto-Filename: `SimTowerVibe_{TowerName}_{YYYY-MM-DD_HHMM}.png`

### Memory Album (Auto-Capture)
- Bei folgenden Events löst das Spiel einen **silent Screenshot** aus und speichert ihn:
  - Quest-Complete (alle, aber das Thumbnail zeigt den Fokus-Raum)
  - Star-Up (Fokus: ganzer Tower, mittlerer Zoom)
  - Event-Start (Viral-Moment, VIP, Blackout)
  - Cathedral platziert (besonderer Weihe-Moment)
  - Tag 100 / Tag 365 / Jahr 2 Milestones
- Screenshots gehen als Base64-DataURL in `GameState.memories: MemoryEntry[]`
  - `MemoryEntry = { id, tick, title, image (base64 PNG, downscaled to 640×360) }`
  - ACHTUNG: Base64-Bilder im Save-Blob wachsen schnell. Limit: 20 Memories pro Save, älteste werden überschrieben
- Alternative (wenn Save zu groß wird): Bilder als separate `/api/memories/:saveId/*`-Endpunkte, DB speichert sie getrennt

### Album-Panel UI
- Neues Panel-Toggle top-rechts (neben Tenants / Quests / Bewohner): "Erinnerungen"
- Dropdown zeigt:
  - 3-spaltiges Grid aus Thumbnails
  - Pro Eintrag: Thumbnail + Titel + Datum
  - Klick auf Thumbnail → Lightbox-Modal, voller Screenshot, Download-Button, "Als Wallpaper exportieren"
  - Right-click → Löschen

### Stamp / Frame
- Beim Export rendert der Capture-Layer einen Art-Deco-Stempel:
  - Unten-links: Art-Deco-Logo "SIMTOWERVIBE" gold
  - Unten-rechts: Tower-Name, Tag X, Star-Rating (filled stars + empty)
  - Optional: Vibe-Label ("Corporate · Tag 87")
  - Diskret, nicht kitschig
- Memory-Thumbnails haben einen dünnen Rahmen + Abgerundete Ecken

### Keybinding
- `K` — Photo Mode
- `V` / `G` / `N` — Vignette / Grain / Night-Override
- `Space` — Shutter (während Photo Mode)
- HelpModal ergänzen

### Future: Time-lapse
- Optional in späterer Version: alle 10 Sim-Minuten automatisch ein Mini-Screenshot, am Ende exportierbar als GIF / MP4 (via `gif.js` oder ffmpeg-wasm). Dieser Plan behandelt nur Still-Fotos.

## Technical approach

**Capture vom Pixi-Canvas**: Pixi's `app.renderer.extract.canvas()` oder `extract.image()` liefert einen Canvas / Image, die wir im Capture-Module zu Blob → PNG konvertieren. DOM-Overlay-Elemente (HUD, Toasts) müssen separat via html-to-image gerastert werden, wenn man sie sichtbar haben will.

**Downscaling**: Memory-Bilder runtersampeln auf 640×360 (16:9) via einem Zwischen-Canvas mit `drawImage` + `imageSmoothingEnabled`. Reduziert 1 MB PNGs auf ~80 KB.

**Save-Größe**: 20 Memories × 80 KB = 1.6 MB Base64 → nach PostgreSQL-Kompression im JSONB etwa 1.2 MB. Akzeptabel für ein einzelnes Save. Wenn's mehr werden, nach B-Option wechseln (separate DB-Tabelle mit BYTEA).

**UI-Hiding**: CSS-Variable `--ui-opacity` auf den App-Shell; Photo-Mode setzt sie auf 0. Alles spielt HUD/Panels über `opacity: var(--ui-opacity)`. Ein-Zeilen-Change.

## Acceptance criteria
- [ ] Photo Mode aktivierbar via `K`, UI fadet sauber raus
- [ ] Shutter-Button exportiert aktuelle Szene + Stamp als PNG-Download
- [ ] Bei Quest-Complete / Star-Up / Cathedral-Place: automatisches Memory wird erzeugt und im Album sichtbar
- [ ] Album-Panel zeigt Thumbnails in Grid, Lightbox funktioniert
- [ ] Save-/Load-Roundtrip bewahrt Memories
- [ ] Tastatur-Shortcuts dokumentiert in HelpModal
- [ ] Exportierter Screenshot sieht "Marketing-fähig" aus (Stamp sauber, keine UI-Artefakte)

## Open questions
- **Base64 in Save vs. separate Tabelle**: Simpler Start = Base64 in `state`. Wenn Saves über 5 MB, split. Vorschlag: v1 base64, v2 Separator-Tabelle.
- **Auto-Memory-Trigger-Rate**: zu viele = Album wird Müllhalde. 20 Memory-Cap mit FIFO-Rotation ist start. Sollten bestimmte Memories "pinbar" sein (nicht überschreibbar)? Vorschlag: ja — Star-Ups und Cathedral-Placements werden gepinnt.
- **Lizenzierung von Exporten**: Brandings ("Made with SimTowerVibe") oder cleaner look? Vorschlag: dezente Brand (kleines Logo unten-rechts) — gibt organisches Marketing ohne zu nerven.
- **Time-lapse in v1?** Nein — separater Plan.

## Links
- Memory: [project_visual_bustle.md](../projects/f--Chris--Git-SimTowerVibe/memory/project_visual_bustle.md)
- Existing screenshot helper: `scripts/screenshot.mjs`
- Logo rendering ref: `.start__logo` CSS + `/apps/web/src/styles/main.css`
