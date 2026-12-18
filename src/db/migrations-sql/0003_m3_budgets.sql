CREATE TABLE `budgets` (
	`id` text PRIMARY KEY NOT NULL,
	`category_id` text,
	`period` text DEFAULT 'monthly' NOT NULL,
	`amount_minor` integer NOT NULL,
	`currency` text NOT NULL,
	`starts_on` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`deleted_at` text,
	`rev` integer DEFAULT 1 NOT NULL,
	`dirty` integer DEFAULT 1 NOT NULL,
	`server_seq` integer
);
--> statement-breakpoint
CREATE INDEX `budgets_category_idx` ON `budgets` (`category_id`);