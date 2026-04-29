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
