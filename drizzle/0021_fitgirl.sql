CREATE TABLE "fitgirl_repacks" (
	"post_id" integer PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"title" text NOT NULL,
	"clean_title" text NOT NULL,
	"normalized_title" text NOT NULL,
	"url" text NOT NULL,
	"categories" integer[] DEFAULT '{}' NOT NULL,
	"published_at" timestamp with time zone NOT NULL,
	"modified_at" timestamp with time zone NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "items" ADD COLUMN "fitgirl_url" text;--> statement-breakpoint
ALTER TABLE "items" ADD COLUMN "fitgirl_title" text;--> statement-breakpoint
ALTER TABLE "items" ADD COLUMN "fitgirl_published_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "items" ADD COLUMN "fitgirl_checked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "items" ADD COLUMN "fitgirl_new" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE INDEX "fitgirl_repacks_norm_idx" ON "fitgirl_repacks" USING btree ("normalized_title");--> statement-breakpoint
CREATE INDEX "fitgirl_repacks_pub_idx" ON "fitgirl_repacks" USING btree ("published_at");