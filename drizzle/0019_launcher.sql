CREATE TABLE "launcher_tokens" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_used_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "steam_id" text;--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "steam_wishlist_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "switch_games" ADD COLUMN "launcher_key" text;