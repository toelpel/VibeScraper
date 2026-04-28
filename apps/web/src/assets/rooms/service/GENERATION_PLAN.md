# Service-area asset generation — outcome (2026-04-28)

2 PixelLab calls for `lobby`. Other service rooms (elevator, stairs, security, housekeeping) still use the legacy vector renderer.

| Asset | Quality | Notes |
|---|---|---|
| `lobby_desk_01.png` | ✅ | Reception desk with monitor + lamp — clear silhouette even at 1-cell width |
| `lobby_plant_01.png` | ✅ | Tall areca palm in dark pot |

Wall + floor: programmatic via `SERVICE_SHELL` (cool slate/pewter walls, dark navy-grey floors, brass+blue specular for that institutional-but-warm feel).

Recipe: see `ROOM_SPRITE_SPECS.lobby` in [room-sprite-renderer.ts](../../../pixi/room-sprite-renderer.ts).
- 2 layers only (hero + fg) — single-cell rooms can't fit much more
- Plant `presence: 0.55`, `corner: "either"`

## Iteration 2 (2026-04-28)

- **Replaced `lobby_desk_01.png`** — new orthographic version (no 3/4 top angle), much more consistent with the rest of the asset library.
- Added `seating_bench_01.png` as an alternative back element (`presence: 0.5`). Some lobbies now show a bench across the back wall instead of the standard reception scene.
- `lobby_desk` `presence` lowered to 0.7 — about 30% of lobbies are now "secondary lobby" entries (just bench + plant, no desk).

## Future kinds in this family
The `service` folder is shared by **5 RoomKinds**: lobby, elevator-shaft, stairs, security, housekeeping. Adding sprite art for the next one means:
1. Add a hero asset (e.g. `elevator_doors_01.png`, `stairs_01.png`)
2. Add a recipe entry to `ROOM_SPRITE_SPECS` keyed by the new RoomKind, all referencing `family: "service"`
3. The `SERVICE_SHELL` palette is already shared — no new palette work
