CREATE TABLE `agent_chats` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`user_id` bigint NOT NULL,
	`team_id` bigint NOT NULL,
	`title` varchar(255) NOT NULL,
	`messages` longtext NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP(3)),
	`updated_at` datetime(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP(3)),
	CONSTRAINT `agent_chats_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `agent_chats` ADD CONSTRAINT `agent_chats_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `agent_chats` ADD CONSTRAINT `agent_chats_team_id_teams_id_fk` FOREIGN KEY (`team_id`) REFERENCES `teams`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `agent_chats_user_id_team_id_updated_at_idx` ON `agent_chats` (`user_id`,`team_id`,`updated_at`);--> statement-breakpoint
CREATE INDEX `agent_chats_team_id_idx` ON `agent_chats` (`team_id`);