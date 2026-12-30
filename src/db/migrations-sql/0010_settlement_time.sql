ALTER TABLE `settlements` ADD `settled_time` text;--> statement-breakpoint
-- Times friends gave their payments before this phone was updated lie behind its cursor: read everything once more.
DELETE FROM `settings` WHERE `key` = 'sync_cursor';
