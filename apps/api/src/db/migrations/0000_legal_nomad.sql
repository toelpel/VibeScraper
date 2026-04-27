CREATE TABLE IF NOT EXISTS "saves" (
	"id" serial PRIMARY KEY NOT NULL,
	"owner" text NOT NULL,
	"name" text NOT NULL,
	"state" jsonb NOT NULL,
	"stars" integer NOT NULL,
	"cash" bigint NOT NULL,
	"tick" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "saves_owner_idx" ON "saves" USING btree ("owner");