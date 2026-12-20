CREATE TABLE `messaging_event` (
	`id` text PRIMARY KEY,
	`provider` text NOT NULL,
	`event_id` text NOT NULL,
	`status` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `messaging_interaction` (
	`id` text PRIMARY KEY,
	`link_id` text NOT NULL,
	`provider` text NOT NULL,
	`chat_id` text NOT NULL,
	`state` text NOT NULL,
	`challenge_id` text,
	`choices` text,
	`media_file_id` text,
	`media_file_unique_id` text,
	`note` text,
	`challenge_date` text NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	CONSTRAINT `fk_messaging_interaction_link_id_messaging_link_id_fk` FOREIGN KEY (`link_id`) REFERENCES `messaging_link`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_messaging_interaction_challenge_id_challenge_id_fk` FOREIGN KEY (`challenge_id`) REFERENCES `challenge`(`id`) ON DELETE CASCADE,
	CONSTRAINT "messaging_interaction_challenge" CHECK(("state" in ('awaiting_photo', 'awaiting_photo_or_skip')) = ("challenge_id" is not null)),
	CONSTRAINT "messaging_interaction_choices" CHECK(("state" in ('awaiting_challenge', 'awaiting_choice')) = ("choices" is not null)),
	CONSTRAINT "messaging_interaction_media" CHECK(("state" = 'awaiting_choice') = ("media_file_id" is not null)),
	CONSTRAINT "messaging_interaction_expiry" CHECK("expires_at" > "created_at")
);
--> statement-breakpoint
CREATE UNIQUE INDEX `messaging_event_provider_event_idx` ON `messaging_event` (`provider`,`event_id`);--> statement-breakpoint
CREATE INDEX `messaging_event_expiry_idx` ON `messaging_event` (`created_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `messaging_interaction_link_chat_idx` ON `messaging_interaction` (`link_id`,`chat_id`);--> statement-breakpoint
CREATE INDEX `messaging_interaction_expiry_idx` ON `messaging_interaction` (`expires_at`);