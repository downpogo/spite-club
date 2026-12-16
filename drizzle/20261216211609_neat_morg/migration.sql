CREATE TABLE `check_in` (
	`id` text PRIMARY KEY,
	`participant_id` text NOT NULL,
	`note` text,
	`attachment_key` text,
	`challenge_date` text NOT NULL,
	`created_at` integer NOT NULL,
	CONSTRAINT `fk_check_in_participant_id_participant_id_fk` FOREIGN KEY (`participant_id`) REFERENCES `participant`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE UNIQUE INDEX `check_in_participant_date_idx` ON `check_in` (`participant_id`,`challenge_date`);