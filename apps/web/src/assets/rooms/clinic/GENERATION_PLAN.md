# Clinic asset generation — outcome (2026-04-29)

4 PixelLab calls, 4/4 keepers.

| Asset | Status | Notes |
|---|---|---|
| `examination_bed_01.png` | ✅ | Padded medical exam table with paper roll + pale-blue sheets + folded gown. Hero variant 1 (general medicine). |
| `dental_chair_01.png` | ✅ | Modern dental chair with articulated light arm + instrument tray + tools. Hero variant 2 (dental specialty). |
| `medical_cabinet_01.png` | ✅ | White glass-front cabinet with 3 shelves of bottles, gauze rolls, pill bottles. Back wall element. |
| `iv_stand_01.png` | ✅ | Chrome IV stand with hanging bag + small patient scale. FG corner. |

Wall + floor: programmatic via `CLINIC_SHELL` (clinical pale-grey walls, medium grey floor, **mint specular highlight** — clean medical palette).

Recipe: see `ROOM_SPRITE_SPECS.clinic` in [room-sprite-renderer.ts](../../../pixi/room-sprite-renderer.ts).
- Back: `medical_cabinet` (always present, alpha 0.93)
- Hero: `pickFrom: ["examination_bed", "dental_chair"]` — general vs dental mode per seed
- FG (either corner): `iv_stand`, presence 0.45

### Specialty differentiation

The hero `pickFrom` produces visible "this is a dental clinic" vs "this is a general clinic" diversity — a tower with multiple clinics now reads as a small medical building with different specialties on different floors, instead of a monoculture of identical exam rooms.
