CREATE TYPE "public"."plan_group" AS ENUM('income', 'bills', 'expenses', 'savings', 'debt');--> statement-breakpoint
CREATE TABLE "plan_amounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"plan_month_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	"planned_pesewas" bigint NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "plan_amounts_not_negative" CHECK ("plan_amounts"."planned_pesewas" >= 0)
);
--> statement-breakpoint
CREATE TABLE "plan_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"item_id" uuid NOT NULL,
	"amount_pesewas" bigint NOT NULL,
	"occurred_on" date NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "plan_entries_amount_positive" CHECK ("plan_entries"."amount_pesewas" > 0)
);
--> statement-breakpoint
CREATE TABLE "plan_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"group" "plan_group" NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "plan_months" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"month" date NOT NULL,
	"carry_over" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "plan_months_is_month_start" CHECK (extract(day from "plan_months"."month") = 1)
);
--> statement-breakpoint
ALTER TABLE "plan_amounts" ADD CONSTRAINT "plan_amounts_plan_month_id_plan_months_id_fk" FOREIGN KEY ("plan_month_id") REFERENCES "public"."plan_months"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plan_amounts" ADD CONSTRAINT "plan_amounts_item_id_plan_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."plan_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plan_entries" ADD CONSTRAINT "plan_entries_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plan_entries" ADD CONSTRAINT "plan_entries_item_id_plan_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."plan_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plan_items" ADD CONSTRAINT "plan_items_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plan_months" ADD CONSTRAINT "plan_months_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "plan_amounts_month_item_idx" ON "plan_amounts" USING btree ("plan_month_id","item_id");--> statement-breakpoint
CREATE INDEX "plan_amounts_item_idx" ON "plan_amounts" USING btree ("item_id");--> statement-breakpoint
CREATE INDEX "plan_entries_user_date_idx" ON "plan_entries" USING btree ("user_id","occurred_on" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "plan_entries_item_idx" ON "plan_entries" USING btree ("item_id");--> statement-breakpoint
CREATE UNIQUE INDEX "plan_items_user_group_name_idx" ON "plan_items" USING btree ("user_id","group",lower("name"));--> statement-breakpoint
CREATE UNIQUE INDEX "plan_months_user_month_idx" ON "plan_months" USING btree ("user_id","month");