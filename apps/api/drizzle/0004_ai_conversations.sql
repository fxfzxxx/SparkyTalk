ALTER TYPE "public"."proposal_status" ADD VALUE 'superseded';--> statement-breakpoint
ALTER TABLE "ai_proposals" ADD COLUMN "parent_id" uuid;--> statement-breakpoint
ALTER TABLE "ai_proposals" ADD CONSTRAINT "ai_proposals_parent_id_ai_proposals_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."ai_proposals"("id") ON DELETE no action ON UPDATE no action;