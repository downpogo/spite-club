ALTER TABLE `challenge` ADD COLUMN `description` text;--> statement-breakpoint
UPDATE `challenge` SET `description` = `goal`;--> statement-breakpoint
ALTER TABLE `challenge` DROP COLUMN `goal`;
