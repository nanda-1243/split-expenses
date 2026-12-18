CREATE INDEX `expense_payers_expense_cover_idx` ON `expense_payers` (`expense_id`,`person_id`,`amount_minor`);--> statement-breakpoint
CREATE INDEX `expense_payers_person_cover_idx` ON `expense_payers` (`person_id`,`expense_id`,`amount_minor`);--> statement-breakpoint
CREATE INDEX `expense_splits_expense_cover_idx` ON `expense_splits` (`expense_id`,`person_id`,`amount_minor`);--> statement-breakpoint
CREATE INDEX `expense_splits_person_cover_idx` ON `expense_splits` (`person_id`,`expense_id`,`amount_minor`);--> statement-breakpoint
CREATE INDEX `expenses_id_live_cover_idx` ON `expenses` (`id`,`deleted_at`,`group_id`,`currency`);