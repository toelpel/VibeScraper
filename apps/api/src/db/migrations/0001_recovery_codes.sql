CREATE TABLE IF NOT EXISTS "players" (
	"id" text PRIMARY KEY NOT NULL,
	"recovery_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"recovered_at" timestamp with time zone,
	CONSTRAINT "players_recovery_hash_unique" UNIQUE("recovery_hash")
);
--> statement-breakpoint
ALTER TABLE "saves" ADD COLUMN IF NOT EXISTS "last_accessed_at" timestamp with time zone DEFAULT now() NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "saves_last_accessed_idx" ON "saves" USING btree ("last_accessed_at");
