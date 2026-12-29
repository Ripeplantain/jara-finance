ALTER TABLE "plan_entries" ADD COLUMN "goal_id" uuid;--> statement-breakpoint
ALTER TABLE "plan_entries" ADD CONSTRAINT "plan_entries_goal_id_goals_id_fk" FOREIGN KEY ("goal_id") REFERENCES "public"."goals"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "plan_entries_goal_idx" ON "plan_entries" USING btree ("goal_id");