CREATE TABLE `ai_providers` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`team_id` bigint NOT NULL,
	`provider` varchar(64) NOT NULL,
	`base_url` text,
	`api_key` text,
	`model_id` text,
	`created_at` datetime(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP(3)),
	`updated_at` datetime(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP(3)),
	CONSTRAINT `ai_providers_id` PRIMARY KEY(`id`),
	CONSTRAINT `ai_providers_team_id_provider_uq` UNIQUE(`team_id`,`provider`)
);
--> statement-breakpoint
ALTER TABLE `ai_providers` ADD CONSTRAINT `ai_providers_team_id_teams_id_fk` FOREIGN KEY (`team_id`) REFERENCES `teams`(`id`) ON DELETE cascade ON UPDATE no action;