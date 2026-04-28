import { bigint, index, integer, jsonb, pgTable, serial, text, timestamp, unique } from "drizzle-orm/pg-core";

/**
 * Saved game states. `state` is the authoritative full GameState; the other
 * scalar columns are denormalized for fast listing in the load-menu.
 */
export const saves = pgTable(
  "saves",
  {
    id: serial("id").primaryKey(),
    /** Anonymous player id from localStorage; will become user id once auth lands. */
    owner: text("owner").notNull(),
    name: text("name").notNull(),
    state: jsonb("state").notNull(),
    stars: integer("stars").notNull(),
    cash: bigint("cash", { mode: "number" }).notNull(),
    tick: integer("tick").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    /**
     * Touched on every read AND write. Lets a future cleanup job evict
     * anonymous saves that nobody has opened in N months without losing
     * actively-played towers that just happen to be paused.
     */
    lastAccessedAt: timestamp("last_accessed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    ownerIdx: index("saves_owner_idx").on(t.owner),
    lastAccessedIdx: index("saves_last_accessed_idx").on(t.lastAccessedAt),
  }),
);

/**
 * Anonymous player → recovery-code mapping. The code is a 16-char Crockford-
 * base32 string shown to the player exactly once at tower creation; only the
 * SHA-256 hash lives in the DB. Recovery is a one-shot exchange: client posts
 * the code, server returns the original `playerId`, client overwrites its
 * localStorage UUID. No long-lived session, no password reset flow needed.
 */
export const players = pgTable("players", {
  id: text("id").primaryKey(),
  recoveryHash: text("recovery_hash").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  recoveredAt: timestamp("recovered_at", { withTimezone: true }),
}, (t) => ({
  recoveryHashUnique: unique("players_recovery_hash_unique").on(t.recoveryHash),
}));

export type SaveRow = typeof saves.$inferSelect;
export type NewSaveRow = typeof saves.$inferInsert;
export type PlayerRow = typeof players.$inferSelect;
