# Gym asset generation — outcome (2026-04-28)

3 PixelLab calls, 2/3 strong + 1 acceptable.

| Asset | Quality | Notes |
|---|---|---|
| `treadmill_row_01.png` | ✅ | Three black treadmills with control panels — very clear gym signature |
| `weight_machine_01.png` | ✅ | Steel weight tree with hex dumbbells + bench in front |
| `mirror_wall_01.png` | ⚠️ | Very minimal — just a faint pale band with thin metal frame. Reads as a subtle reflection accent rather than a defined mirror, which actually works well as a back-band layer at alpha 0.88 |

Wall + floor: programmatic via `GYM_SHELL` (cool slate/charcoal walls, near-black rubber floor, neon-cyan / mint accents).

Recipe: see `ROOM_SPRITE_SPECS.gym` in [room-sprite-renderer.ts](../../../pixi/room-sprite-renderer.ts).
- Back: `mirror_wall` (always present, alpha 0.88)
- Hero: `treadmill_row`, jitter ±3px
- FG (either corner): `weight_machine`, presence 0.5

## Iteration 2 (2026-04-28) — mirror upgrade

`mirror_wall_01.png` regenerated with explicit "thick black metal frame" + "two adjacent panels with thin mullion" wording. Now reads as two clear teal-tinted glass mirrors with a strong dark frame instead of just a faint band. Major visual improvement.
