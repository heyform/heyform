CREATE TABLE `ai_models` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`team_id` bigint NOT NULL,
	`feature` varchar(64) NOT NULL,
	`provider_id` bigint NOT NULL,
	`model_id` text NOT NULL,
	`model_name` text NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP(3)),
	`updated_at` datetime(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP(3)),
	CONSTRAINT `ai_models_id` PRIMARY KEY(`id`),
	CONSTRAINT `ai_models_team_id_feature_uq` UNIQUE(`team_id`,`feature`)
);
--> statement-breakpoint
CREATE TABLE `ai_providers` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`team_id` bigint NOT NULL,
	`provider` varchar(64) NOT NULL,
	`base_url` text,
	`api_key` text,
	`created_at` datetime(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP(3)),
	`updated_at` datetime(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP(3)),
	CONSTRAINT `ai_providers_id` PRIMARY KEY(`id`),
	CONSTRAINT `ai_providers_team_id_provider_uq` UNIQUE(`team_id`,`provider`)
);
--> statement-breakpoint
ALTER TABLE `ai_models` ADD CONSTRAINT `ai_models_team_id_teams_id_fk` FOREIGN KEY (`team_id`) REFERENCES `teams`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `ai_models` ADD CONSTRAINT `ai_models_provider_id_ai_providers_id_fk` FOREIGN KEY (`provider_id`) REFERENCES `ai_providers`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `ai_providers` ADD CONSTRAINT `ai_providers_team_id_teams_id_fk` FOREIGN KEY (`team_id`) REFERENCES `teams`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `ai_models_provider_id_idx` ON `ai_models` (`provider_id`);