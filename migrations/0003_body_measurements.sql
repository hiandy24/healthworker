CREATE TABLE `body_measurements` (
	`id` text PRIMARY KEY NOT NULL,
	`local_date` text NOT NULL,
	`local_time` text,
	`weight_kg` real,
	`body_fat_percent` real,
	`waist_cm` real,
	`skeletal_muscle_kg` real,
	`body_fat_method` text,
	`notes` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	CONSTRAINT "body_local" CHECK("body_measurements"."local_date" BETWEEN '1900-01-01' AND '9999-12-30' AND date("body_measurements"."local_date",'+0 days') IS "body_measurements"."local_date" AND ("body_measurements"."local_time" IS NULL OR ("body_measurements"."local_time" GLOB '[0-2][0-9]:[0-5][0-9]' AND "body_measurements"."local_time"<'24:00'))),
	CONSTRAINT "body_present" CHECK(coalesce("body_measurements"."weight_kg","body_measurements"."body_fat_percent","body_measurements"."waist_cm","body_measurements"."skeletal_muscle_kg") IS NOT NULL),
	CONSTRAINT "body_sizes" CHECK(("body_measurements"."weight_kg" IS NULL OR ("body_measurements"."weight_kg">0 AND "body_measurements"."weight_kg"<=1000)) AND ("body_measurements"."waist_cm" IS NULL OR ("body_measurements"."waist_cm">0 AND "body_measurements"."waist_cm"<=1000)) AND ("body_measurements"."skeletal_muscle_kg" IS NULL OR ("body_measurements"."skeletal_muscle_kg">0 AND "body_measurements"."skeletal_muscle_kg"<=coalesce("body_measurements"."weight_kg",1000)))),
	CONSTRAINT "body_fat" CHECK(("body_measurements"."body_fat_percent" IS NULL OR ("body_measurements"."body_fat_percent">0 AND "body_measurements"."body_fat_percent"<100)) AND ("body_measurements"."body_fat_method" IS NULL OR ("body_measurements"."body_fat_percent" IS NOT NULL AND "body_measurements"."body_fat_method" IN ('bia','dxa','skinfold','other')))),
	CONSTRAINT "body_meta" CHECK(typeof("body_measurements"."version")='integer' AND "body_measurements"."version">0 AND ("body_measurements"."notes" IS NULL OR length("body_measurements"."notes")<=4000))
);
--> statement-breakpoint
CREATE INDEX `body_date_time` ON `body_measurements` (`local_date`,`local_time`,`created_at`,`id`);