# Plan: Musik-System (80s/90s Sim-Game Vibe)

## Status
**Shipped** (Phase 3, mit anderem Ansatz). Statt MP3-Tracks: prozeduraler WebAudio-Synth in `apps/web/src/audio/audio-engine.ts` — Am-F-C-G-Pad-Loop @ 78 BPM, sparsame pentatonische Melodie, low-passed Brown-Noise-City-Hum, gelegentlicher Honk. SFX-Hooks für `place`/`celebrate`/`fire`/`click`. Pinia-Store `stores/audio.ts` mit Mute/Cycle-Modes via localStorage, `AudioToggle.vue` HUD top-right mit Volume-Slider. Erspart Asset-Pipeline + Lizenz-Issues; Content-Sourcing ist damit obsolet.

## Goal
Ambiente-Musik im Stil von SimCity 2000 / Theme Hospital / SimTower / A-Train. Loops, automatische Crossfades, HUD-Toggle zum Muten, Lautstärke-Slider, persistente Einstellungen.

## Why
- Musik ist "halb der Vibe" der klassischen Sims
- Stille wirkt bei längeren Play-Sessions leer
- 80s/90s-Sim-Musik-Stil passt perfekt zur SimTower-Hommage-Identität

## Scope

### Audio-Pipeline
- `apps/web/src/audio/engine.ts` — Lightweight Web-Audio-API-Wrapper
  - `playTrack(trackId)` mit Fade-in
  - `crossfadeTo(trackId, durationMs)` zum nahtlosen Übergang
  - `setMasterVolume(0..1)` + `mute()` / `unmute()`
  - Sfx-Channel separat vom Music-Channel (für spätere sfx: quest-complete, place, demolish)
- Respect Browser-Autoplay-Policy: erste User-Geste (Klick auf Start-Screen) triggert `engine.init()`
- `<audio>`-Element für jeden Track, vorgeladen mit `preload="auto"`

### Track-Library (initial 3–5 Tracks, je 2–4 Min)
- **Day-Track**: optimistisch, leichter Funk-Jazz, 120 bpm, helle Synths
- **Night-Track**: ruhiger, smoother, Ambient-Pad mit warmem Bass
- **Rush-Hour-Track**: etwas drängender, stärkerer Rhythmus
- **Crisis-Track**: minimal, spannungsvoll für Events (Blackout, Storm)
- **Cathedral-Unlock-Stinger**: kurzer (~15s) festlicher Hit für 5★-Moment

### Track-Selection-Logic
- `apps/web/src/audio/track-selector.ts`
  - Input: Tageszeit, aktives Event, Stars, Vibe
  - Output: gewünschter Track-ID
- Blend-Regeln:
  - Crisis-Track übersteuert Day/Night bei aktivem negativem Event
  - Bei Star-Up: Cathedral-Stinger einwerfen, dann zurück auf Day/Night

### Track-Sourcing
- **Option A — CC0/Royalty-free**: itch.io, OpenGameArt, Pixabay Music mit Tags "chiptune", "synthwave", "90s game"
- **Option B — AI-generiert** (Suno, Udio): nicht zuerst, Chris hat's nicht explizit angefragt
- **Option C — Selbst komponiert**: zeitaufwändig, aber authentisch
- Vorschlag: **Option A** für Initial-Library, später überdenken
- Tracks als `apps/web/public/audio/*.mp3` ablegen (LFS wenn irgendwann > 50 MB)
- Credits im README + in einem About-Dialog

### HUD
- `apps/web/src/components/AudioHud.vue`
- Kleiner Speaker-Icon + Slider, positioniert neben Help-Button (bottom-right)
- Click auf Icon: togglen Mute
- Rechtsklick / Hover: Slider aufklappen
- Persistiert via `localStorage` unter `simtower.audio.{muted,volume}`
- Respektiert `prefers-reduced-motion` / Browser-Mute-Präferenzen nicht direkt, aber Volume startet bei 0.4 (dezent)

### Sfx (optional in diesem Batch)
Kleine Library für:
- Quest-Complete: "pling"
- Star-Up: "fanfare"
- Place: kurzes "tick"
- Demolish: "thud"
- Error: niedriges "nope"
Ziehen den Celebrate-Effekt (Confetti) akustisch nach — verstärken beide.

## Technical approach

**Warum nicht ein Library wie howler.js?**
- Howler ist mature und behandelt Browser-Quirks gut
- 15 KB gzipped, nicht dramatisch
- Vorschlag: **howler.js** trotzdem nicht benutzen in erster Version — die Web-Audio-API direkt reicht für unsere Bedürfnisse und eine Custom-Wrapper ist 150 Zeilen. Falls Cross-Browser-Issues auftauchen, Howler-Swap ist billig.

**File-Format**: MP3 (broadste Browser-Kompatibilität, kleine Files). OGG Vorbis als Fallback wenn Safari-Probleme — kann später.

**Buffer vs. HTMLAudio**: Für Musik-Loops ist HTMLAudio-Element OK. Für Sfx mit kurzer Latenz lieber AudioBuffer via `fetch` + `decodeAudioData`.

**Save-Integration**: Audio-Settings sind *nicht* Teil vom GameState — sie gehören in localStorage (User-Preference, nicht Save).

## Acceptance criteria
- [ ] `audio/engine.ts` mit Play / Crossfade / Volume / Mute funktioniert
- [ ] 3+ Tracks geladen und rotieren korrekt durch Day/Night
- [ ] HUD-Control mit Mute + Volume-Slider, persistiert
- [ ] Autoplay-Policy-konform: keine Console-Errors, keine stillen Fails
- [ ] Sfx bei mindestens Quest-Complete + Place + Star-Up
- [ ] Mute-Setting überlebt Reload
- [ ] Tracks + Credits im README
- [ ] Kein Performance-Impact messbar (Audio läuft im eigenen Thread)

## Open questions
- **Track-Quelle**: Welche Lizenz-Quelle bevorzugt Chris? Vorschlag: CC0 von Pixabay Music / OpenGameArt. Fallback: selbst komponieren mit einer DAW-friendly AI wie Riffusion — muss klargestellt werden.
- **Budget für Tracks**: Chris hat $ nicht genannt. Wenn royalty-free, kostet nur Zeit für Kuration. Wenn commissioned, kleiner 4-stelliger Betrag.
- **Sfx im Initial-Scope**: könnte separat als Plan rausgezogen werden. Vorschlag: Sfx minimal mit der Musik zusammen, 5 One-Shots reichen.
- **Gezeitete Gesamt-Stimmung**: Soll die Musik an Vibe-Identität gekoppelt sein (Corporate-Playlist vs. Bohemian-Playlist)? Vorschlag: nicht in v1, eventuell später als Tech-Tree-Node ("Kuratierte Playlist freischalten").

## Links
- Memory: [project_music.md](../projects/f--Chris--Git-SimTowerVibe/memory/project_music.md)
- HelpModal (für Tastenkürzel `M` = Mute): `apps/web/src/components/HelpModal.vue`
