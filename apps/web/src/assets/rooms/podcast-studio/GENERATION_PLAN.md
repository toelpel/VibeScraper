# Podcast studio asset generation — outcome

## Initial pass (2026-04-29, via new create_object API)
3 PixelLab calls, 2/3 keepers (foam_wall failed and went unfilled).

| Asset | Status | Notes |
|---|---|---|
| `mic_setup_01.png` | ✅ | Round wooden table + 2 broadcast mics on boom arms + ON-AIR sign glowing red. Hero variant 1 (interview mode). |
| `mixing_console_01.png` | ✅ | Wide audio console with sliders/knobs, audio-waveform monitor behind, ergonomic chair. Hero variant 2 (production mode). |
| `foam_wall_01.png` | ❌ | First attempt came back as a framed gold record. Skipped at the time; back layer was inactive — root cause of the room reading as empty. |

Plus `guitar_stand_01.png` was added in a later pass as fg accent.

Wall + floor: programmatic via `PODCAST_STUDIO_SHELL` (deep charcoal walls, near-black floor, warm amber + mint LED accents).

## Density pass (2026-04-30, /room-fix podcast-studio)

Triggered by /room-review feedback: *"Wirkt etwas leer"*. Two root causes identified:
1. The `foam_wall` asset was missing — the back layer rendered as a void, leaving the upper half of the room empty grey-shell.
2. Only one fg accent (guitar_stand at presence 0.5) so >50% of variants showed nothing in the foreground corners either.

| Asset | Action | Reason |
|---|---|---|
| `foam_wall_01.png` | **generated** (was missing!) | Acoustic foam pyramid pattern at 128px source. Tileable. Now back-scaled across the upper room band so studios read as actual sound-treated booths. |
| `on_air_sign_01.png` | **new** | Classic illuminated red ON AIR sign with white typography on black frame. New `fg2` accent on the left wall (raised, bottomInset:9) — instantly readable studio iconography paired opposite the guitar stand. |

Spec changes:
- `guitar_stand`: `corner: "either"` → `"right"`, `presence: 0.5` → `0.65` (paired with on_air_sign on left for symmetric anchor).
- New `fg2`: `on_air_sign` at left, raised, `presence: 0.7`.

Recipe: see `ROOM_SPRITE_SPECS["podcast-studio"]` in [room-sprite-renderer.ts](../../../pixi/room-sprite-renderer.ts).
- Back: `foam_wall` (always present, 0.95 alpha) — finally filled
- Hero: `pickFrom: ["mic_setup", "mixing_console"]` — interview vs production mode per seed
- FG (right corner): `guitar_stand`, presence 0.65
- FG2 (left wall, raised): `on_air_sign`, presence 0.7

### After-state verification (2026-04-30)

Captured 6 variants at day=0.5, occupancy=0.7. Foam wall now visible across the back, ON AIR sign reads in ~70% of variants. Density transformed from "void back wall + lonely hero" to a proper recording booth feel. Reference: `f:/tmp/room-fix-podcast-studio-before.png` / `room-fix-podcast-studio-after.png`.
