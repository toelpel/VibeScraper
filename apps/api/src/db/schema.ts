import { bigint, index, integer, jsonb, pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";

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
  },
  (t) => ({
    ownerIdx: index("saves_owner_idx").on(t.owner),
  }),
);

export type SaveRow = typeof saves.$inferSelect;
export type NewSaveRow = typeof saves.$inferInsert;
