/** Current save-game schema version. Bump on breaking changes and add a migration. */
export const SAVE_SCHEMA_VERSION = 7;

/** One simulated minute per tick. */
export const TICK_MINUTES = 1;

/** Ground floor index; basement floors are negative. */
export const GROUND_FLOOR = 0;

/**
 * Lowest floor the player can build on. Floors below GROUND_FLOOR are the
 * "Untergrund" — a thematically distinct domain with its own rooms (Tiefgarage,
 * Speakeasy, Boiler-Room, …), excavation costs, and ambient lighting. Tuned
 * to 4 levels deep: enough room for a meaningful sub-tower (parking +
 * service + speakeasy + utility), shallow enough that excavation cost (which
 * scales linearly with depth) stays a real spending choice.
 */
export const MIN_FLOOR = -4;

/**
 * Per-floor multiplier applied to build cost when placing rooms below ground.
 * Excavation, structural reinforcement, drainage — gets exponentially more
 * fiddly the deeper you go. At MIN_FLOOR=-4 the base cost is exactly doubled.
 *
 * Formula: 1 + EXCAVATION_COST_PER_FLOOR * |floor|
 *   floor=0  → 1.00× (normal)
 *   floor=-1 → 1.25×
 *   floor=-2 → 1.50×
 *   floor=-3 → 1.75×
 *   floor=-4 → 2.00×
 */
export const EXCAVATION_COST_PER_FLOOR = 0.25;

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
