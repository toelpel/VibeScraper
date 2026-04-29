/** Current save-game schema version. Bump on breaking changes and add a migration. */
export const SAVE_SCHEMA_VERSION = 6;

/** One simulated minute per tick. */
export const TICK_MINUTES = 1;

/** Ground floor index; basement floors are negative. */
export const GROUND_FLOOR = 0;

/** Grid cell width in tower-units (one "cell" = one office-width). */
export const CELL_WIDTH = 1;

/** One floor height in tower-units. */
export const FLOOR_HEIGHT = 1;

/**
 * Fraction of a room's effective build cost refunded when it's demolished.
 * Set high enough that experimenting with layouts feels safe (a wrong call
 * costs you a quarter), low enough that placement is still a real decision
 * and not consequence-free.
 */
export const DEMOLITION_REFUND_RATIO = 0.75;

/**
 * Max riders an elevator cab can carry simultaneously. The static
 * `ROOM_CAPACITY[elevator-shaft] = 6` value is the *comfort load* used by
 * `elevator.ts` for routing — over 6 riders, the per-floor cost ramps up
 * linearly; the cab still fits this many before refusing to board. This
 * constant is the physical-fit ceiling, used by RoomDetail's "Im Aufzug"
 * readout and by person-sim's boarding logic.
 *
 * Bumped 8 → 10 in 2026-04-29 after early-game playtesting showed a
 * single-cab shaft already saturating at ~6 offices + 6 condos
 * (≈ 30 commuters all pushing through the lobby in the morning rush).
 * Tech `cab-capacity-bonus` stacks on top: Hochleistungsaufzug +2,
 * Express-Bündel +2 → up to 14 with full research.
 */
export const ELEVATOR_CAB_CAPACITY = 10;
