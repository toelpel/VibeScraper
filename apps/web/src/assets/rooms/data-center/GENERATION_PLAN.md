# Data-center asset generation — outcome (2026-04-29)

4 PixelLab calls, 4/4 keepers.

| Asset | Status | Notes |
|---|---|---|
| `server_racks_01.png` | ✅ | 4 black server cabinets with green/blue LED indicator rows + cable bundles at bottom. Hero variant 1. |
| `mainframe_console_01.png` | ✅ | 3-monitor operator workstation on curved black desk with cyan glow. Hero variant 2 (NOC mode). |
| `cable_tray_01.png` | ✅ | Industrial cable tray with red/blue/yellow/white cable bundles. Back-band overhead. |
| `cooling_unit_01.png` | ✅ | Tall HVAC cabinet with vent + cooling fins + temp display. FG corner accent. |

Wall + floor: programmatic via `DATA_CENTER_SHELL` (gunmetal walls, raised-floor near-black, electric-cyan LED accent).

Recipe: see `ROOM_SPRITE_SPECS["data-center"]` in [room-sprite-renderer.ts](../../../pixi/room-sprite-renderer.ts).
- Back: `cable_tray` (always present, alpha 0.95)
- Hero: `pickFrom: ["server_racks", "mainframe_console"]` — alternates per data-center seed
- FG (either corner): `cooling_unit`, presence 0.5

### Architectural note

The cyan LED accents in DATA_CENTER_SHELL.floorAccent give the floor a faint "raised-floor-with-LED-strips" feel that complements the cable_tray's bright cable colors above. Cool industrial palette differentiates it sharply from office (warm-grey) and shop (charcoal-cream).
