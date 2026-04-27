---
name: save-migration
description: Bump the save-game schema version and scaffold a migration when GameState shape changes. Use when adding/removing/renaming fields on GameState or PlacedRoom, or when the user says "migrate saves" or "bump save version".
---

# /save-migration — schema version bump + migration stub

When invoked, you coordinate a safe change to the persisted game-state shape.

## Inputs you collect

- What change is being made? (added field, removed field, renamed field, nested restructure)
- What's the default value for added fields?
- Is the old-shape data still readable, or do we need a transform?

## Edits to make

1. **`packages/shared/src/constants.ts`**
   - Bump `SAVE_SCHEMA_VERSION` by 1.

2. **`packages/shared/src/migrations/`** (create folder if missing)
   - Create `v{N}.ts` exporting a function `migrateToVN(state: unknown): GameState` that takes the prior shape and returns the current shape.
   - Re-export from `migrations/index.ts` with a dispatch map keyed by incoming version.

3. **`packages/shared/src/game-state.ts`**
   - Update the `GameState` / `PlacedRoom` / etc. interfaces to reflect the new shape.
   - Update `createInitialState` accordingly.

4. **`packages/shared/src/save-io.ts`** (create if missing)
   - Add or update `loadGameState(raw: unknown): GameState` that:
     - Reads `raw.schemaVersion`
     - Runs migrations forward in order up to current
     - Validates final shape (zod)
     - Throws a clear error on unreadable shapes

5. **Test** in `packages/shared/src/migrations/v{N}.test.ts`:
   - Given a minimal save at the previous version, assert the migration produces the expected new shape.
   - Round-trip: create initial → serialize → loadGameState → deep-equal.

## Acceptance check

- `pnpm typecheck` passes
- `pnpm test` passes
- Update CHANGELOG.md (create if missing) with a short note: `save v{N}: <what changed>`

## Do not

- Do **not** mutate existing migration files — they're a historical record.
- Do **not** skip the test — save migrations are the riskiest class of bug in this project.
