ALTER TABLE `agent_chats` ADD `form_id` bigint;--> statement-breakpoint
ALTER TABLE `agent_chats` ADD CONSTRAINT `agent_chats_form_id_forms_id_fk` FOREIGN KEY (`form_id`) REFERENCES `forms`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `agent_chats_form_id_idx` ON `agent_chats` (`form_id`);