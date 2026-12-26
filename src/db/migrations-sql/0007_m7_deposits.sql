ALTER TABLE `settlements` ADD `kind` text DEFAULT 'settle_up' NOT NULL;--> statement-breakpoint
ALTER TABLE `settlements` ADD `source_expense_id` text;