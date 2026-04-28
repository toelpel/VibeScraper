# Shop asset generation — outcome (2026-04-28)

## Iteration 1 (initial — DEPRECATED)

3 PixelLab calls. Looked OK in isolation but architecturally wrong vs how a
storefront actually reads. Original assets were:
- `shelf_wall_01` — colorful product boxes (too busy, too small in scale)
- `checkout_counter_01` — clinical small white counter (felt clinical, not retail)
- `glass_front_01` — single mannequin display (deplaziert when next to shelves)

Recipe placed `shelf_wall` as the centered hero with checkout + glass-front
as corner accents. The pieces didn't compose into a coherent storefront.

## Iteration 2 (2026-04-28, final)

3 regen PixelLab calls + 1 architecture rewrite. User shared a TREND & CO.
boutique storefront reference: charcoal frame + cream interior + plants at
the bay seams + wood-tone shelves. Matched that aesthetic.

| Asset | Quality | Notes |
|---|---|---|
| `shelf_wall_01.png` | ✅ | 4 rows of cream/beige paper bags on warm honey-wood shelving — exactly the Aesop / Le Labo vibe of the reference |
| `checkout_counter_01.png` | ✅ | Substantial dark-walnut counter, register tablet on top, bag stack — fits as a centerpiece, not an accent |
| `plant_01.png` | ✅ | Sculptural slim ficus in matte-charcoal floor pot — boutique-appropriate |
| `glass_front_01.png` | ❌ removed | Mannequin didn't compose with the others; deleted from disk |

### Architecture change

`shelf_wall` is now the **back layer** (full back-wall coverage), checkout
is the **hero** (centered in front of the shelves), and `plant` is an
optional fg accent. This matches how a real storefront cutaway reads —
one continuous shelving wall behind a service counter — not three
isolated pieces of furniture.

### Palette change

`SHOP_SHELL` was rewritten:
- Walls: deep charcoal/espresso (the storefront's structural lacquered frame)
- Floors: warm beige/honey (polished marble feel)
- Floor accent: bright cream sheen (gallery-like)
- Wainscot: warm wood tones

Recipe: see `ROOM_SPRITE_SPECS.shop` in [room-sprite-renderer.ts](../../../pixi/room-sprite-renderer.ts).

### What we'd add if we had more PixelLab budget

A small `pendant_lamps` back-overlay (similar to the restaurant's pendants)
to mimic the boutique reference's hanging dome lights — would give the shop
a final polish layer. Skipped for now to stay budget-conscious.
