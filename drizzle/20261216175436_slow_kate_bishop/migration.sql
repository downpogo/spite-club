CREATE TABLE `challenge` (
	`id` text PRIMARY KEY,
	`name` text NOT NULL,
	`goal` text NOT NULL,
	`start_date` text NOT NULL,
	`duration_days` integer NOT NULL,
	`frequency` text DEFAULT 'daily' NOT NULL,
	`attachment_required` integer DEFAULT false NOT NULL,
	`created_by` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT `fk_challenge_created_by_user_id_fk` FOREIGN KEY (`created_by`) REFERENCES `user`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `participant` (
	`id` text PRIMARY KEY,
	`challenge_id` text NOT NULL,
	`user_id` text NOT NULL,
	`joined_at` integer NOT NULL,
	CONSTRAINT `fk_participant_challenge_id_challenge_id_fk` FOREIGN KEY (`challenge_id`) REFERENCES `challenge`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_participant_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
ALTER TABLE `user` ADD `role` text DEFAULT 'user' NOT NULL;--> statement-breakpoint
CREATE INDEX `challenge_created_by_idx` ON `challenge` (`created_by`);--> statement-breakpoint
CREATE INDEX `challenge_start_date_idx` ON `challenge` (`start_date`);--> statement-breakpoint
CREATE UNIQUE INDEX `participant_challenge_user_idx` ON `participant` (`challenge_id`,`user_id`);--> statement-breakpoint
CREATE INDEX `participant_user_id_idx` ON `participant` (`user_id`);