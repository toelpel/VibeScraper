# Podcast studio asset generation — outcome (2026-04-29)

3 PixelLab calls via new `create_object` API, 2/3 keepers.

| Asset | Status | Notes |
|---|---|---|
| `mic_setup_01.png` | ✅ | Round wooden table + 2 broadcast mics on boom arms + ON-AIR sign glowing red. Hero variant 1 (interview mode). |
| `mixing_console_01.png` | ✅ | Wide audio console with sliders/knobs, audio-waveform monitor behind, ergonomic chair. Hero variant 2 (production mode). |
| `foam_wall_01.png` | ❌ | Came back as just a framed gold record on brown background — not the requested foam wedge wall. Skipped; back layer inactive until regen. |

Wall + floor: programmatic via `PODCAST_STUDIO_SHELL` (deep charcoal walls, near-black floor, warm amber + mint LED accents).

Recipe: see `ROOM_SPRITE_SPECS["podcast-studio"]` in [room-sprite-renderer.ts](../../../pixi/room-sprite-renderer.ts).
- Back: `foam_wall` — currently inactive (asset missing)
- Hero: `pickFrom: ["mic_setup", "mixing_console"]` — interview vs production mode per seed

### Future regen for foam_wall

The asset missed the brief. Try with stronger visual anchor: "a wide horizontal wall covered in dense triangular acoustic foam pyramids in alternating black and dark grey, rendered in repeating wedge pattern from edge to edge of the canvas, no other objects, no framed pictures". The original failure was likely "framed gold record" being the visually dominant element.
