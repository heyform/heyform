-- Case-sensitive comparisons like PostgreSQL. Tables created later inherit this default.
ALTER DATABASE CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;--> statement-breakpoint
CREATE TABLE `api_key_workspaces` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`api_key_id` bigint NOT NULL,
	`workspace_id` bigint NOT NULL,
	CONSTRAINT `api_key_workspaces_id` PRIMARY KEY(`id`),
	CONSTRAINT `api_key_workspaces_api_key_id_workspace_id_uq` UNIQUE(`api_key_id`,`workspace_id`)
);
--> statement-breakpoint
CREATE TABLE `api_keys` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`owner_id` bigint NOT NULL,
	`token_hash` varchar(255) NOT NULL,
	`token_prefix` text,
	`token_suffix` text,
	`name` text NOT NULL,
	`scopes` json NOT NULL,
	`workspace_access` varchar(32) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP(3)),
	`expires_at` bigint,
	`revoked_at` datetime(3),
	CONSTRAINT `api_keys_id` PRIMARY KEY(`id`),
	CONSTRAINT `api_keys_token_hash_uq` UNIQUE(`token_hash`)
);
--> statement-breakpoint
CREATE TABLE `brand_kits` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`team_id` bigint NOT NULL,
	`logo` text,
	`theme` json,
	CONSTRAINT `brand_kits_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `form_analytics` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`form_id` bigint NOT NULL,
	`day` date NOT NULL,
	`total_visits` bigint NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP(3)),
	`updated_at` datetime(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP(3)),
	CONSTRAINT `form_analytics_id` PRIMARY KEY(`id`),
	CONSTRAINT `form_analytics_form_id_day_uq` UNIQUE(`form_id`,`day`)
);
--> statement-breakpoint
CREATE TABLE `form_reports` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`form_id` bigint NOT NULL,
	`responses` json DEFAULT ('[]'),
	`created_at` datetime(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP(3)),
	`updated_at` datetime(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP(3)),
	CONSTRAINT `form_reports_id` PRIMARY KEY(`id`),
	CONSTRAINT `form_reports_form_id_uq` UNIQUE(`form_id`)
);
--> statement-breakpoint
CREATE TABLE `forms` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`uid` varchar(16) NOT NULL,
	`team_id` bigint NOT NULL,
	`project_id` bigint NOT NULL,
	`member_id` bigint,
	`name` varchar(1024) NOT NULL DEFAULT 'Untitled',
	`description` longtext,
	`interactive_mode` int NOT NULL DEFAULT 1,
	`kind` int NOT NULL DEFAULT 1,
	`settings` json,
	`fields` json DEFAULT ('[]'),
	`hidden_fields` json DEFAULT ('[]'),
	`translations` json DEFAULT ('{}'),
	`logics` json DEFAULT ('[]'),
	`draft_logics` json,
	`variables` json DEFAULT ('[]'),
	`fields_updated_at` bigint DEFAULT 0,
	`theme_settings` json,
	`stripe_account` json,
	`retention_at` bigint DEFAULT -1,
	`suspended` boolean DEFAULT false,
	`drafts` longtext,
	`published_at` bigint DEFAULT 0,
	`version` int DEFAULT 0,
	`topic` text,
	`reference` longtext,
	`generated_at` bigint DEFAULT 0,
	`status` int NOT NULL DEFAULT 1,
	`created_at` datetime(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP(3)),
	`updated_at` datetime(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP(3)),
	CONSTRAINT `forms_id` PRIMARY KEY(`id`),
	CONSTRAINT `forms_uid_unique` UNIQUE(`uid`)
);
--> statement-breakpoint
CREATE TABLE `integration_connections` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`team_id` bigint NOT NULL,
	`provider` varchar(64) NOT NULL,
	`account_id` varchar(255) NOT NULL,
	`account_email` text,
	`account_name` text,
	`scopes` json DEFAULT ('[]'),
	`tokens` json DEFAULT ('{}'),
	`token_version` int DEFAULT 0,
	`status` int NOT NULL DEFAULT 1,
	`status_reason` text,
	`created_by` bigint,
	`created_at` datetime(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP(3)),
	`updated_at` datetime(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP(3)),
	CONSTRAINT `integration_connections_id` PRIMARY KEY(`id`),
	CONSTRAINT `integration_connections_team_id_provider_account_id_uq` UNIQUE(`team_id`,`provider`,`account_id`)
);
--> statement-breakpoint
CREATE TABLE `integration_records` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`form_id` bigint NOT NULL,
	`app_id` varchar(64) NOT NULL,
	`integration_id` bigint NOT NULL,
	`submission_id` bigint NOT NULL,
	`status` int NOT NULL,
	`attempt` int NOT NULL,
	`max_attempts` int NOT NULL,
	`will_retry` boolean DEFAULT false,
	`error` longtext,
	`pending_key` boolean GENERATED ALWAYS AS ((case when `status` = 0 then true end)) VIRTUAL,
	`created_at` datetime(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP(3)),
	`updated_at` datetime(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP(3)),
	CONSTRAINT `integration_records_id` PRIMARY KEY(`id`),
	CONSTRAINT `integration_records_integration_id_submission_id_uq` UNIQUE(`integration_id`,`submission_id`,`pending_key`)
);
--> statement-breakpoint
CREATE TABLE `integrations` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`form_id` bigint NOT NULL,
	`app_id` varchar(64) NOT NULL,
	`config` json DEFAULT ('{}'),
	`third_party_oauth_id` bigint,
	`connection_id` bigint,
	`api_key` text,
	`api_key_hint` text,
	`status` int NOT NULL DEFAULT 1,
	`created_at` datetime(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP(3)),
	`updated_at` datetime(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP(3)),
	CONSTRAINT `integrations_id` PRIMARY KEY(`id`),
	CONSTRAINT `integrations_form_id_app_id_uq` UNIQUE(`form_id`,`app_id`)
);
--> statement-breakpoint
CREATE TABLE `project_members` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`project_id` bigint NOT NULL,
	`member_id` bigint NOT NULL,
	CONSTRAINT `project_members_id` PRIMARY KEY(`id`),
	CONSTRAINT `project_members_project_id_member_id_uq` UNIQUE(`project_id`,`member_id`)
);
--> statement-breakpoint
CREATE TABLE `projects` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`uid` varchar(16) NOT NULL,
	`team_id` bigint NOT NULL,
	`name` text NOT NULL,
	`icon` text,
	`owner_id` bigint,
	`avatar` text,
	`created_at` datetime(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP(3)),
	`updated_at` datetime(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP(3)),
	CONSTRAINT `projects_id` PRIMARY KEY(`id`),
	CONSTRAINT `projects_uid_unique` UNIQUE(`uid`)
);
--> statement-breakpoint
CREATE TABLE `submission_answers` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`submission_id` bigint NOT NULL,
	`form_id` bigint NOT NULL,
	`field_id` varchar(191) NOT NULL,
	`kind` varchar(64) NOT NULL,
	`value` json,
	CONSTRAINT `submission_answers_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `submission_ip_limits` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`form_id` bigint NOT NULL,
	`ip` varchar(191) NOT NULL,
	`count` int NOT NULL,
	`expired_at` bigint NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP(3)),
	`updated_at` datetime(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP(3)),
	CONSTRAINT `submission_ip_limits_id` PRIMARY KEY(`id`),
	CONSTRAINT `submission_ip_limits_form_id_ip_uq` UNIQUE(`form_id`,`ip`)
);
--> statement-breakpoint
CREATE TABLE `submissions` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`form_id` bigint NOT NULL,
	`pseudonym_id` varchar(191),
	`category` varchar(32) NOT NULL DEFAULT 'inbox',
	`title` text NOT NULL,
	`answers` json DEFAULT ('[]'),
	`hidden_fields` json DEFAULT ('[]'),
	`variables` json DEFAULT ('[]'),
	`start_at` bigint,
	`end_at` bigint,
	`ip` text,
	`language` text,
	`user_agent` json,
	`status` int NOT NULL DEFAULT 1,
	`created_at` datetime(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP(3)),
	`updated_at` datetime(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP(3)),
	CONSTRAINT `submissions_id` PRIMARY KEY(`id`),
	CONSTRAINT `submissions_form_id_pseudonym_id_uq` UNIQUE(`form_id`,`pseudonym_id`)
);
--> statement-breakpoint
CREATE TABLE `team_invitations` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`team_id` bigint NOT NULL,
	`email` varchar(320) NOT NULL,
	`expire_at` bigint NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP(3)),
	`updated_at` datetime(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP(3)),
	CONSTRAINT `team_invitations_id` PRIMARY KEY(`id`),
	CONSTRAINT `team_invitations_team_id_email_uq` UNIQUE(`team_id`,`email`)
);
--> statement-breakpoint
CREATE TABLE `team_members` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`team_id` bigint NOT NULL,
	`member_id` bigint NOT NULL,
	`role` int NOT NULL,
	`last_seen_at` bigint DEFAULT 0,
	CONSTRAINT `team_members_id` PRIMARY KEY(`id`),
	CONSTRAINT `team_members_team_id_member_id_uq` UNIQUE(`team_id`,`member_id`)
);
--> statement-breakpoint
CREATE TABLE `team_owners` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`team_id` bigint NOT NULL,
	`user_id` bigint NOT NULL,
	CONSTRAINT `team_owners_id` PRIMARY KEY(`id`),
	CONSTRAINT `team_owners_team_id_user_id_uq` UNIQUE(`team_id`,`user_id`)
);
--> statement-breakpoint
CREATE TABLE `teams` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`uid` varchar(16) NOT NULL,
	`name` text NOT NULL,
	`owner_id` bigint NOT NULL,
	`avatar` text,
	`remove_branding` boolean,
	`invite_code` varchar(64) NOT NULL,
	`invite_code_expire_at` bigint NOT NULL,
	`allow_join_by_invite_link` boolean DEFAULT true,
	`invite_link_reset_at` bigint,
	`storage_quota` bigint,
	`created_at` datetime(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP(3)),
	`updated_at` datetime(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP(3)),
	CONSTRAINT `teams_id` PRIMARY KEY(`id`),
	CONSTRAINT `teams_uid_unique` UNIQUE(`uid`),
	CONSTRAINT `teams_invite_code_unique` UNIQUE(`invite_code`)
);
--> statement-breakpoint
CREATE TABLE `third_party_oauths` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`app_id` varchar(64) NOT NULL,
	`open_id` varchar(255) NOT NULL,
	`scope` varchar(4096) NOT NULL DEFAULT '',
	`scope_hash` char(64) GENERATED ALWAYS AS ((sha2(`scope`, 256))) STORED,
	`user` json,
	`tokens` json,
	`created_at` datetime(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP(3)),
	`updated_at` datetime(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP(3)),
	CONSTRAINT `third_party_oauths_id` PRIMARY KEY(`id`),
	CONSTRAINT `third_party_oauths_app_id_open_id_scope_uq` UNIQUE(`app_id`,`open_id`,`scope_hash`)
);
--> statement-breakpoint
CREATE TABLE `user_activities` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`kind` text NOT NULL,
	`user_id` bigint NOT NULL,
	`device_id` text NOT NULL,
	`ip` text NOT NULL,
	`user_agent` json,
	`is_confirm` boolean,
	`addition` json,
	`created_at` datetime(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP(3)),
	`updated_at` datetime(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP(3)),
	CONSTRAINT `user_activities_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `user_social_accounts` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`kind` varchar(64) NOT NULL,
	`user_id` bigint NOT NULL,
	`open_id` varchar(255) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP(3)),
	`updated_at` datetime(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP(3)),
	CONSTRAINT `user_social_accounts_id` PRIMARY KEY(`id`),
	CONSTRAINT `user_social_accounts_kind_open_id_uq` UNIQUE(`kind`,`open_id`),
	CONSTRAINT `user_social_accounts_kind_user_id_uq` UNIQUE(`kind`,`user_id`)
);
--> statement-breakpoint
CREATE TABLE `users` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`name` text NOT NULL,
	`email` varchar(320),
	`email_key` varchar(320) GENERATED ALWAYS AS ((nullif(`email`, ''))) VIRTUAL,
	`password` text,
	`avatar` text,
	`phone_number` text,
	`address` text,
	`note` text,
	`lang` varchar(32) DEFAULT 'en',
	`customer_id` text,
	`is_email_verified` boolean DEFAULT false,
	`is_deletion_scheduled` boolean DEFAULT false,
	`deletion_scheduled_at` bigint DEFAULT 0,
	`is_blocked` boolean DEFAULT false,
	`blocked_at` bigint,
	`last_checked_at` bigint DEFAULT 0,
	`published_form_at` bigint DEFAULT 0,
	`source` text,
	`created_at` datetime(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP(3)),
	`updated_at` datetime(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP(3)),
	CONSTRAINT `users_id` PRIMARY KEY(`id`),
	CONSTRAINT `users_email_uq` UNIQUE(`email_key`)
);
--> statement-breakpoint
ALTER TABLE `api_key_workspaces` ADD CONSTRAINT `api_key_workspaces_api_key_id_api_keys_id_fk` FOREIGN KEY (`api_key_id`) REFERENCES `api_keys`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `api_key_workspaces` ADD CONSTRAINT `api_key_workspaces_workspace_id_teams_id_fk` FOREIGN KEY (`workspace_id`) REFERENCES `teams`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `api_keys` ADD CONSTRAINT `api_keys_owner_id_users_id_fk` FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `brand_kits` ADD CONSTRAINT `brand_kits_team_id_teams_id_fk` FOREIGN KEY (`team_id`) REFERENCES `teams`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `form_analytics` ADD CONSTRAINT `form_analytics_form_id_forms_id_fk` FOREIGN KEY (`form_id`) REFERENCES `forms`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `form_reports` ADD CONSTRAINT `form_reports_form_id_forms_id_fk` FOREIGN KEY (`form_id`) REFERENCES `forms`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `forms` ADD CONSTRAINT `forms_team_id_teams_id_fk` FOREIGN KEY (`team_id`) REFERENCES `teams`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `forms` ADD CONSTRAINT `forms_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `forms` ADD CONSTRAINT `forms_member_id_users_id_fk` FOREIGN KEY (`member_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `integration_connections` ADD CONSTRAINT `integration_connections_team_id_teams_id_fk` FOREIGN KEY (`team_id`) REFERENCES `teams`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `integration_connections` ADD CONSTRAINT `integration_connections_created_by_users_id_fk` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `integration_records` ADD CONSTRAINT `integration_records_form_id_forms_id_fk` FOREIGN KEY (`form_id`) REFERENCES `forms`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `integration_records` ADD CONSTRAINT `integration_records_integration_id_integrations_id_fk` FOREIGN KEY (`integration_id`) REFERENCES `integrations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `integration_records` ADD CONSTRAINT `integration_records_submission_id_submissions_id_fk` FOREIGN KEY (`submission_id`) REFERENCES `submissions`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `integrations` ADD CONSTRAINT `integrations_form_id_forms_id_fk` FOREIGN KEY (`form_id`) REFERENCES `forms`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `integrations` ADD CONSTRAINT `integrations_third_party_oauth_id_third_party_oauths_id_fk` FOREIGN KEY (`third_party_oauth_id`) REFERENCES `third_party_oauths`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `integrations` ADD CONSTRAINT `integrations_connection_id_integration_connections_id_fk` FOREIGN KEY (`connection_id`) REFERENCES `integration_connections`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `project_members` ADD CONSTRAINT `project_members_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `project_members` ADD CONSTRAINT `project_members_member_id_users_id_fk` FOREIGN KEY (`member_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `projects` ADD CONSTRAINT `projects_team_id_teams_id_fk` FOREIGN KEY (`team_id`) REFERENCES `teams`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `projects` ADD CONSTRAINT `projects_owner_id_users_id_fk` FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `submission_answers` ADD CONSTRAINT `submission_answers_submission_id_submissions_id_fk` FOREIGN KEY (`submission_id`) REFERENCES `submissions`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `submission_answers` ADD CONSTRAINT `submission_answers_form_id_forms_id_fk` FOREIGN KEY (`form_id`) REFERENCES `forms`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `submission_ip_limits` ADD CONSTRAINT `submission_ip_limits_form_id_forms_id_fk` FOREIGN KEY (`form_id`) REFERENCES `forms`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `submissions` ADD CONSTRAINT `submissions_form_id_forms_id_fk` FOREIGN KEY (`form_id`) REFERENCES `forms`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `team_invitations` ADD CONSTRAINT `team_invitations_team_id_teams_id_fk` FOREIGN KEY (`team_id`) REFERENCES `teams`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `team_members` ADD CONSTRAINT `team_members_team_id_teams_id_fk` FOREIGN KEY (`team_id`) REFERENCES `teams`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `team_members` ADD CONSTRAINT `team_members_member_id_users_id_fk` FOREIGN KEY (`member_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `team_owners` ADD CONSTRAINT `team_owners_team_id_teams_id_fk` FOREIGN KEY (`team_id`) REFERENCES `teams`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `team_owners` ADD CONSTRAINT `team_owners_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `teams` ADD CONSTRAINT `teams_owner_id_users_id_fk` FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `user_activities` ADD CONSTRAINT `user_activities_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `user_social_accounts` ADD CONSTRAINT `user_social_accounts_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `api_key_workspaces_workspace_id_idx` ON `api_key_workspaces` (`workspace_id`);--> statement-breakpoint
CREATE INDEX `api_keys_owner_id_idx` ON `api_keys` (`owner_id`);--> statement-breakpoint
CREATE INDEX `brand_kits_team_id_idx` ON `brand_kits` (`team_id`);--> statement-breakpoint
CREATE INDEX `forms_team_id_project_id_idx` ON `forms` (`team_id`,`project_id`);--> statement-breakpoint
CREATE INDEX `forms_project_id_idx` ON `forms` (`project_id`);--> statement-breakpoint
CREATE INDEX `forms_member_id_idx` ON `forms` (`member_id`);--> statement-breakpoint
CREATE INDEX `integration_connections_provider_account_id_idx` ON `integration_connections` (`provider`,`account_id`);--> statement-breakpoint
CREATE INDEX `integration_connections_created_by_idx` ON `integration_connections` (`created_by`);--> statement-breakpoint
CREATE INDEX `integration_records_integration_id_created_at_idx` ON `integration_records` (`integration_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `integration_records_form_id_app_id_idx` ON `integration_records` (`form_id`,`app_id`);--> statement-breakpoint
CREATE INDEX `integration_records_created_at_idx` ON `integration_records` (`created_at`);--> statement-breakpoint
CREATE INDEX `integration_records_submission_id_idx` ON `integration_records` (`submission_id`);--> statement-breakpoint
CREATE INDEX `integrations_third_party_oauth_id_idx` ON `integrations` (`third_party_oauth_id`);--> statement-breakpoint
CREATE INDEX `integrations_connection_id_idx` ON `integrations` (`connection_id`);--> statement-breakpoint
CREATE INDEX `project_members_member_id_idx` ON `project_members` (`member_id`);--> statement-breakpoint
CREATE INDEX `projects_team_id_idx` ON `projects` (`team_id`);--> statement-breakpoint
CREATE INDEX `projects_owner_id_idx` ON `projects` (`owner_id`);--> statement-breakpoint
CREATE INDEX `submission_answers_form_id_field_id_idx` ON `submission_answers` (`form_id`,`field_id`);--> statement-breakpoint
CREATE INDEX `submission_answers_submission_id_idx` ON `submission_answers` (`submission_id`);--> statement-breakpoint
CREATE INDEX `submission_ip_limits_expired_at_idx` ON `submission_ip_limits` (`expired_at`);--> statement-breakpoint
CREATE INDEX `submissions_form_id_status_id_idx` ON `submissions` (`form_id`,`status`,`id`);--> statement-breakpoint
CREATE INDEX `submissions_form_id_start_at_idx` ON `submissions` (`form_id`,`start_at`);--> statement-breakpoint
CREATE INDEX `team_members_member_id_idx` ON `team_members` (`member_id`);--> statement-breakpoint
CREATE INDEX `team_owners_user_id_idx` ON `team_owners` (`user_id`);--> statement-breakpoint
CREATE INDEX `teams_owner_id_idx` ON `teams` (`owner_id`);--> statement-breakpoint
CREATE INDEX `user_activities_user_id_idx` ON `user_activities` (`user_id`);--> statement-breakpoint
CREATE INDEX `user_social_accounts_user_id_idx` ON `user_social_accounts` (`user_id`);