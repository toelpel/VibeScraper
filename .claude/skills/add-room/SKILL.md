---
name: add-room
description: Scaffold a new room type end-to-end for VibeScraper. Use when the user asks to add a room, amenity, or facility (e.g. "add a rooftop garden", "new room: podcast studio"). Touches ROOM_SPECS in packages/shared, renderer code in apps/web/src/pixi, and optionally build-menu entries.
---

# /add-room — scaffold a new room type

When invoked, you gather the room's spec from the user (or infer from context), then make coordinated edits across the monorepo.

## Required spec fields

Ask the user to confirm or supply:

- **kind** — kebab-case identifier (e.g. `podcast-studio`)
- **displayName** — human label (e.g. "Podcast Studio")
- **width** — grid cells (1–6)
- **height** — floors (1–3)
- **cost** — build cost in $
- **minStars** — 1–5, earliest star tier it unlocks at
- **vibe affinity** (optional) — one of `corporate | bohemian | luxe | gritty | eco`
- **description** — 1-sentence tooltip copy

## Edits to make

1. **`packages/shared/src/rooms.ts`**
   - Add `kind` to the `RoomKind` union
   - Add an entry to `ROOM_SPECS` with the spec
   - If `vibeAffinity` is provided, add it as an optional field

2. **`packages/shared/src/rooms-display.ts`** (create if missing)
   - Add `ROOM_DISPLAY[kind] = { name, description, color }` for tooltips/UI

3. **`apps/web/src/pixi/room-renderer.ts`** (create if missing, otherwise add case)
   - Add a rendering function `render{KindPascal}(g: Graphics, opts)` that draws the room within its cell footprint — stylized, not realistic. Aim for charm + readability.
   - Pick a signature color that fits the palette in CLAUDE.md's style guide.

4. **`packages/shared/src/economy.ts`** (create if missing)
   - Add an entry to `ROOM_ECONOMY[kind]` with `{ maintenance, baseIncome }` numbers.

5. **Test** — add a vitest covering: the room appears in `ROOM_SPECS`, has a positive cost, a renderer entry exists.

## Acceptance check

After edits:
- `pnpm typecheck` passes
- `pnpm test` passes
- Mention the new room in the conversation summary, showing the spec in a table.
- If the dev server is running, take a screenshot to visually confirm.

## Style notes

- Renderers should feel **cozy + modern**, not literal. A podcast studio is evoked with a microphone silhouette + warm light, not a realistic photo.
- Stick to the palette; use alpha for glow effects.
- Consider one subtle animated detail (a pulsing light, a spinning fan) as a Pixi ticker-driven tween.
