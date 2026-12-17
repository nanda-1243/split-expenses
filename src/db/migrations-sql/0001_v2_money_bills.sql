CREATE TABLE `drafts` (
	`id` text PRIMARY KEY NOT NULL,
	`source` text NOT NULL,
	`direction` text NOT NULL,
	`raw_text` text,
	`amount_minor` integer NOT NULL,
	`currency` text DEFAULT 'INR' NOT NULL,
	`merchant` text,
	`occurred_on` text NOT NULL,
	`reference` text,
	`account` text,
	`suggested_category_id` text,
	`suggested_group_id` text,
	`payload_json` text,
	`status` text DEFAULT 'pending' NOT NULL,
	`result_id` text,
	`dedupe_key` text NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `drafts_dedupe_idx` ON `drafts` (`dedupe_key`);--> statement-breakpoint
CREATE INDEX `drafts_status_idx` ON `drafts` (`status`,`occurred_on`);--> statement-breakpoint
CREATE TABLE `incomes` (
	`id` text PRIMARY KEY NOT NULL,
	`description` text NOT NULL,
	`source` text,
	`notes` text,
	`category_id` text NOT NULL,
	`amount_minor` integer NOT NULL,
	`currency` text NOT NULL,
	`fx_rate_to_base` real DEFAULT 1 NOT NULL,
	`received_on` text NOT NULL,
	`recurring_rule_id` text,
	`created_by` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`deleted_at` text,
	`rev` integer DEFAULT 1 NOT NULL,
	`dirty` integer DEFAULT 1 NOT NULL,
	`server_seq` integer,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `incomes_date_idx` ON `incomes` (`received_on`);--> statement-breakpoint
CREATE TABLE `rules` (
	`id` text PRIMARY KEY NOT NULL,
	`pattern` text NOT NULL,
	`category_id` text,
	`group_id` text,
	`enabled` integer DEFAULT true NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`deleted_at` text,
	`rev` integer DEFAULT 1 NOT NULL,
	`dirty` integer DEFAULT 1 NOT NULL,
	`server_seq` integer
);
--> statement-breakpoint
ALTER TABLE `categories` ADD `kind` text DEFAULT 'expense' NOT NULL;--> statement-breakpoint
ALTER TABLE `groups` ADD `start_on` text;--> statement-breakpoint
ALTER TABLE `groups` ADD `end_on` text;--> statement-breakpoint
ALTER TABLE `recurring_rules` ADD `kind` text DEFAULT 'expense' NOT NULL;--> statement-breakpoint
ALTER TABLE `recurring_rules` ADD `mode` text DEFAULT 'auto' NOT NULL;--> statement-breakpoint
ALTER TABLE `recurring_rules` ADD `last_run_on` text;