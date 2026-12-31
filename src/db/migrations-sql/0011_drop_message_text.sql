-- The words of bank messages, notifications and shared mails. What the app needs of them was written down just before (src/db/dropMessageText.ts).
ALTER TABLE `drafts` DROP COLUMN `raw_text`;--> statement-breakpoint
-- They are still in the unused parts of the file: src/db/open.ts writes it anew, and then takes this away.
INSERT INTO `settings` (`key`, `value`) VALUES ('clean_file', '1') ON CONFLICT DO NOTHING;
