ALTER TABLE "items" ADD COLUMN "release_date" date;--> statement-breakpoint
ALTER TABLE "items" ADD COLUMN "release_label" text;--> statement-breakpoint
ALTER TABLE "items" ADD COLUMN "awaiting_release" boolean DEFAULT false NOT NULL;