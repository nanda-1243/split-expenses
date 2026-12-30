CREATE TABLE `expense_orders` (
	`id` text PRIMARY KEY NOT NULL,
	`entry_ids` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`deleted_at` text,
	`rev` integer DEFAULT 1 NOT NULL,
	`dirty` integer DEFAULT 1 NOT NULL,
	`server_seq` integer
);
--> statement-breakpoint
-- Orders friends saved before this phone was updated lie behind its cursor: read everything once more.
DELETE FROM `settings` WHERE `key` = 'sync_cursor';
