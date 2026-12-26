CREATE TABLE `messages` (
	`id` text PRIMARY KEY NOT NULL,
	`group_id` text NOT NULL,
	`expense_id` text,
	`author_person_id` text NOT NULL,
	`body` text NOT NULL,
	`edited_at` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`deleted_at` text,
	`rev` integer DEFAULT 1 NOT NULL,
	`dirty` integer DEFAULT 1 NOT NULL,
	`server_seq` integer
);
--> statement-breakpoint
CREATE INDEX `messages_group_created_idx` ON `messages` (`group_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `messages_expense_created_idx` ON `messages` (`expense_id`,`created_at`);