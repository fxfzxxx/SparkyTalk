CREATE TYPE "public"."schedule_period" AS ENUM('day', 'am', 'pm');--> statement-breakpoint
ALTER TABLE "employees" ADD COLUMN "active" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "schedule_entries" ADD COLUMN "period" "schedule_period" DEFAULT 'day' NOT NULL;--> statement-breakpoint
ALTER TABLE "sites" ADD COLUMN "archived" boolean DEFAULT false NOT NULL;