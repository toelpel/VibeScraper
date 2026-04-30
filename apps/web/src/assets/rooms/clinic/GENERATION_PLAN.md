# Clinic asset generation — outcome

## Initial pass (2026-04-29)
4 PixelLab calls, 4/4 keepers.

| Asset | Status | Notes |
|---|---|---|
| `examination_bed_01.png` | ✅ | Padded medical exam table with paper roll + pale-blue sheets + folded gown. Hero variant 1 (general medicine). |
| `dental_chair_01.png` | ✅ | Modern dental chair with articulated light arm + instrument tray + tools. Hero variant 2 (dental specialty). |
| `medical_cabinet_01.png` | ✅ | White glass-front cabinet with 3 shelves of bottles, gauze rolls, pill bottles. Back wall element. |
| `iv_stand_01.png` | ✅ | Chrome IV stand with hanging bag + small patient scale. FG corner. |

## Polish pass (2026-04-30, /room-fix clinic)

Triggered by /room-review feedback: *"Assets zu groß und nicht wirklich passend, Medizinschrank horizontal verzogen"*. Two of the three problems were spec-level (oversized hero/fg + cabinet rendering as a tiny lone speck on the back wall), and one needed a new asset (additional fg2 for diversity).

| Asset | Action | Reason |
|---|---|---|
| `xray_viewer_01.png` | **new** | Wall-mounted x-ray light box with chest-cavity radiograph clipped to it. New `fg2` left-wall accent — instantly readable as medical and adds variety opposite the IV stand. |

Code-only fixes (no regen needed for the existing 4 assets):
- `medical_cabinet` placement: `repeat: false` → `repeat: true, maxCount: 2`. The cabinet is portrait/narrow; with `repeat:false` it rendered as a single small cabinet centered on a mostly-empty wall. With unbounded tile, it produced 5-6 cabinets which read as a pharmacy shelf, not a clinic. `maxCount:2` with the new even-distribution mode anchors them at 1/3 and 2/3 of the wall — flanking the room rather than crowding it.
- Hero `maxHeightFrac`: 0.55 → 0.45. Bed/chair were dominating the room.
- IV stand `maxHeightFrac`: 0.85 → 0.65, `presence`: 0.45 → 0.65, `corner`: "either" → "right" (paired with xray on left for symmetric anchor).

Wall + floor: programmatic via `CLINIC_SHELL` (clinical pale-grey walls, medium grey floor, **mint specular highlight** — clean medical palette).

Recipe: see `ROOM_SPRITE_SPECS.clinic` in [room-sprite-renderer.ts](../../../pixi/room-sprite-renderer.ts).
- Back: `medical_cabinet` (always present, evenly distributed with maxCount:2 — one cabinet per side of the back wall)
- Hero: `pickFrom: ["examination_bed", "dental_chair"]` — general vs dental mode per seed
- FG (right corner): `iv_stand`, presence 0.65
- FG2 (left wall, raised): `xray_viewer`, presence 0.6 — gives 4 density permutations

### After-state verification (2026-04-30)

Captured 6 variants at day=0.5, occupancy=0.7. Cabinets now visible as a row across the back wall. Bed no longer oversized. X-ray viewer adds clear medical-iconography read on the left wall in ~60% of variants. Diversity bumped from "all 6 look identical" to 4 visibly distinct compositions.

Reference captures: `f:/tmp/room-fix-clinic-before.png` / `f:/tmp/room-fix-clinic-after.png`.

### Specialty differentiation

The hero `pickFrom` produces visible "this is a dental clinic" vs "this is a general clinic" diversity — a tower with multiple clinics now reads as a small medical building with different specialties on different floors, instead of a monoculture of identical exam rooms.
