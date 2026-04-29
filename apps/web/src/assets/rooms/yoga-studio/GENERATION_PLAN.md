# Yoga studio asset generation — outcome (2026-04-29, via new create_object API)

3 PixelLab calls, 3/3 keepers — all via the new **consistent-style** `create_object` API.

| Asset | Status | Notes |
|---|---|---|
| `yoga_mats_01.png` | ✅ | 3 rolled-out mats in muted earth-tones (terracotta/sage/cream) with folded towels and a river stone. Active-practice hero variant. |
| `meditation_altar_01.png` | ✅ | Wooden platform with indigo zafu cushion + 2 white candles + sukkulent + stone bowl. Contemplative-mode hero variant. |
| `shoji_wall_01.png` | ✅ | 4 traditional Japanese paper-screen sliding doors with warm light glowing through the rice paper. Strong silhouette. |

Wall + floor: programmatic via `YOGA_STUDIO_SHELL` (warm sand walls, light bamboo floor, cream specular).

Recipe: see `ROOM_SPRITE_SPECS["yoga-studio"]` in [room-sprite-renderer.ts](../../../pixi/room-sprite-renderer.ts).
- Back: `shoji_wall` (always present)
- Hero: `pickFrom: ["yoga_mats", "meditation_altar"]` — practice vs contemplation mode per seed
- No fg accent — minimalism is the aesthetic

### New API observation

The `create_object` consistent-style mode produces visibly more uniform output across a batch than the older `create_map_object` did. All three yoga assets share the same warm tone, line weight, and shading depth — they look like a coherent set rather than 3 individually-prompted images.
