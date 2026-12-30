ALTER TABLE `expenses` ADD `spent_time` text;--> statement-breakpoint
-- The older version ignored the times friends had set, and sync never sends a row twice: read
-- everything from the server once more, so they arrive.
DELETE FROM `settings` WHERE `key` = 'sync_cursor';
