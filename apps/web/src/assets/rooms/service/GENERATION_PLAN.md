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

## Iteration 3 (2026-04-28) — elevator + stairs

Added two new sprite-rendered transport rooms.

| Asset | Notes |
|---|---|
| `elevator_shaft_01.png` | Tall narrow shaft frame: vertical rails, central cable, counterweight, top pulley. Dark industrial palette. Renders as `back-scaled` filling the full inner area. The moving elevator cab is drawn ON TOP by `person-sim.ts` into the `elevators` Graphics layer (which sits above `roomSprites` in z-order), so the sprite must NOT include a cab — only the static structure. |
| `stairs_01.png` | Single diagonal flight: dark wood treads + risers, brass handrail with vertical balusters. Renders as `hero-centered` filling 95% of inner height. Static — no overlay. |

Both kinds use the existing `SERVICE_SHELL` palette so the cool slate/pewter walls + dark navy-grey floors match lobby/security/housekeeping for consistent service-area readability.

## Iteration 4 (2026-04-29) — security + housekeeping rooms wired

4 new assets via consistent-style `create_object` API. Shares the existing `service` family folder + `SERVICE_SHELL`.

| Asset | Used by | Notes |
|---|---|---|
| `security_desk_01.png` | `security` recipe (hero) | Substantial dark wood desk with 3 small monitors showing camera feeds in cool blue + walkie-talkie + clipboard. |
| `security_cctv_01.png` | `security` recipe (back) | 3×2 grid of CCTV monitors with cool blue glow. |
| `housekeeping_cart_01.png` | `housekeeping` recipe (hero) | Classic yellow housekeeping cart with stacked towels + linens + black trash bag + cleaning supplies. |
| `linen_shelf_01.png` | `housekeeping` recipe (back) | Tall white shelving with neatly folded white/blue/grey linens + toiletry basket. |

Recipes: `ROOM_SPRITE_SPECS.security` and `ROOM_SPRITE_SPECS.housekeeping` in [room-sprite-renderer.ts](../../../pixi/room-sprite-renderer.ts). Both use back+hero only (1-cell rooms; minimalist composition).

### Architectural insight

The elevator pattern (sprite for static structure + Graphics for moving piece on top) is reusable. Future kinds that want similar "static frame + animated content" splits (e.g. metro tracks with a passing train, fire safety doors that open/close) can follow the same recipe: render the frame as `back-scaled` in the sprite path, keep the moving content in a higher z-order Graphics/Container layer, with the recipe NOT including the moving piece.

## Future kinds in this family
The `service` folder is shared by **5 RoomKinds**: lobby, elevator-shaft, stairs, security, housekeeping. Adding sprite art for the next one means:
1. Add a hero asset (e.g. `elevator_doors_01.png`, `stairs_01.png`)
2. Add a recipe entry to `ROOM_SPRITE_SPECS` keyed by the new RoomKind, all referencing `family: "service"`
3. The `SERVICE_SHELL` palette is already shared — no new palette work

## Lobby polish (2026-04-30)

User feedback from /room-review: *"Tisch im Hintergrund bei einigen Varianten ist störend und sieht nicht gut aus"*. Diagnosis: `seating_bench` was placed via `back-scaled` which stretched the cream bench across the 32px-wide single-cell back wall — it read as a "weird flat table behind the desk". Replaced with a proper wall-mounted art piece.

| Asset | Action | Notes |
|---|---|---|
| `lobby_art_01.png` | **new** | Art Deco gold-framed sunburst panel on deep navy. Mounted high on the back wall via back-aspect-preserved + repeat:false (single piece, native aspect, no smearing). |

Spec: `seating_bench` removed from lobby back layer. New `lobby_art` on back at presence 0.7. Hero presence bumped 0.75→0.85 so the desk/armchair-pair is more reliably present. fg lobby_plant presence 0.55→0.6.

## Stairs + Elevator overhaul (2026-04-30)

User: *"Überarbeite noch die Treppe sowie den Aufzug."* /room-review previously flagged stairs as: *"Nicht front-facing und etwas pixelig"*.

| Asset | Action | Notes |
|---|---|---|
| `stairs_01.png` | regenerated | Old version was a 3/4-perspective stairs with chunky 3D risers visible. New: pure side-elevation — diagonal stair line with horizontal step treads + vertical balusters + brass handrail + walnut wood frame. Strict-orthographic, front-facing as the user wants. |
| `elevator_shaft_01.png` | regenerated | Old version was a dark navy block with minimal details. New: modern shaft frame with chrome guide rails, hoisting cable, counterweight, bronze top motor housing, brass floor markings ("10") and structural cross-bracing. Reads instantly as "elevator" at any zoom. The cab is still drawn separately by `person-sim.ts` — the sprite just provides the static shaft frame. |

No spec changes — both rooms are 1×1 cells with single-asset specs.

## Elevator-shaft tile-fix (2026-04-30)

User: *"Das Asset hat oben immer die Aufhängung der Aufzugkabine, auch wenn der Abschnitt in der Mitte des Schachts ist."*

Problem: prior `elevator_shaft_01.png` had a bronze motor/pulley housing at the very top. When elevator-shaft rooms stack vertically across multiple floors, EVERY tile showed the motor → looked like 5 motors in one shaft.

Fix: regenerated with NO motor housing, NO pulley wheel. Just rails + cable + counterweight + cross-bracing extending cleanly to the top edge of the canvas. Top edge is now a mid-shaft cross-section, designed to TILE VERTICALLY — multi-floor shafts read as one continuous open shaft instead of a stack of false motor rooms.

The motor housing could later be re-introduced as a separate `elevator_motor_top` overlay rendered only on the topmost shaft cell of each contiguous vertical run (game-scene already detects these stacks for the cab routing). Skipped for now since the rails+cable+counterweight read clearly as "elevator shaft" without it.
