CREATE TYPE "public"."material_move" AS ENUM('brought', 'left_on_site', 'taken_back');--> statement-breakpoint
CREATE TABLE "material_lines" (
	"record_id" uuid NOT NULL,
	"material_id" uuid NOT NULL,
	"quantity" double precision NOT NULL,
	CONSTRAINT "material_lines_record_id_material_id_pk" PRIMARY KEY("record_id","material_id")
);
--> statement-breakpoint
CREATE TABLE "material_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"site_id" uuid NOT NULL,
	"employee_id" uuid NOT NULL,
	"move" "material_move" NOT NULL,
	"at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "materials" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"name" text NOT NULL,
	"unit" text NOT NULL,
	"sort_order" integer NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "materials_company_name_unit" UNIQUE("company_id","name","unit")
);
--> statement-breakpoint
CREATE TABLE "work_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"site_id" uuid NOT NULL,
	"employee_id" uuid NOT NULL,
	"target_id" uuid NOT NULL,
	"level" text,
	"name" text NOT NULL,
	"stage" "stage",
	"status" "progress_status" NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "material_lines" ADD CONSTRAINT "material_lines_record_id_material_records_id_fk" FOREIGN KEY ("record_id") REFERENCES "public"."material_records"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "material_lines" ADD CONSTRAINT "material_lines_material_id_materials_id_fk" FOREIGN KEY ("material_id") REFERENCES "public"."materials"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "material_records" ADD CONSTRAINT "material_records_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "material_records" ADD CONSTRAINT "material_records_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "material_records" ADD CONSTRAINT "material_records_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "materials" ADD CONSTRAINT "materials_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_log" ADD CONSTRAINT "work_log_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_log" ADD CONSTRAINT "work_log_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_log" ADD CONSTRAINT "work_log_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "material_records_company_site_idx" ON "material_records" USING btree ("company_id","site_id","at");--> statement-breakpoint
CREATE INDEX "work_log_company_at_idx" ON "work_log" USING btree ("company_id","at");--> statement-breakpoint
INSERT INTO "materials" ("company_id", "name", "unit", "sort_order")
SELECT c."id", m.* FROM "companies" c CROSS JOIN (VALUES
  ('1.0 线', '米', 0), ('1.5 线', '米', 1), ('2.5 线', '米', 2), ('LED 灯', '个', 3), ('开关', '个', 4),
  ('插座', '个', 5), ('底盒', '个', 6), ('毛巾架', '个', 7), ('三合一浴霸', '个', 8), ('排气扇', '个', 9)
) AS m;--> statement-breakpoint
-- Progress recorded before the log existed: the latest change of each room and item is still known.
INSERT INTO "work_log" ("company_id", "site_id", "employee_id", "target_id", "level", "name", "stage", "status", "at")
SELECT s."company_id", s."id", p."updated_by", r."id", l."name", r."name", p."stage", p."status", p."updated_at"
FROM "room_progress" p JOIN "rooms" r ON r."id" = p."room_id" JOIN "levels" l ON l."id" = r."level_id" JOIN "sites" s ON s."id" = l."site_id"
WHERE p."updated_by" IS NOT NULL AND p."status" <> 'not_started';--> statement-breakpoint
INSERT INTO "work_log" ("company_id", "site_id", "employee_id", "target_id", "name", "status", "at")
SELECT s."company_id", s."id", i."updated_by", i."id", i."name", i."status", i."updated_at"
FROM "site_items" i JOIN "sites" s ON s."id" = i."site_id"
WHERE i."updated_by" IS NOT NULL AND i."status" <> 'not_started';
