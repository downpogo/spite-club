CREATE TABLE `messaging_link` (
	`id` text PRIMARY KEY,
	`user_id` text NOT NULL,
	`provider` text NOT NULL,
	`external_user_id` text NOT NULL,
	`external_display_name` text,
	`linked_at` integer NOT NULL,
	CONSTRAINT `fk_messaging_link_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `messaging_link_request` (
	`id` text PRIMARY KEY,
	`user_id` text NOT NULL,
	`provider` text NOT NULL,
	`token_hash` text NOT NULL UNIQUE,
	`external_user_id` text,
	`external_display_name` text,
	`code_hash` text,
	`failed_attempts` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	CONSTRAINT `fk_messaging_link_request_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE,
	CONSTRAINT "messaging_link_request_sender_code" CHECK(("external_user_id" is null) = ("code_hash" is null)),
	CONSTRAINT "messaging_link_request_attempts" CHECK("failed_attempts" >= 0),
	CONSTRAINT "messaging_link_request_expiry" CHECK("expires_at" > "created_at")
);
--> statement-breakpoint
CREATE UNIQUE INDEX `messaging_link_user_provider_idx` ON `messaging_link` (`user_id`,`provider`);--> statement-breakpoint
CREATE UNIQUE INDEX `messaging_link_provider_sender_idx` ON `messaging_link` (`provider`,`external_user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `messaging_link_request_user_provider_idx` ON `messaging_link_request` (`user_id`,`provider`);--> statement-breakpoint
CREATE INDEX `messaging_link_request_expiry_idx` ON `messaging_link_request` (`expires_at`);