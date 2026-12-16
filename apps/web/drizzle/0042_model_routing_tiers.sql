CREATE TABLE `model_role_assignments` (
	`role` text PRIMARY KEY NOT NULL,
	`model_config_id` text NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`model_config_id`) REFERENCES `model_configs`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `model_role_assignments_modelConfigId_idx` ON `model_role_assignments` (`model_config_id`);--> statement-breakpoint
ALTER TABLE `chats` ADD `difficulty_tier` text;--> statement-breakpoint
INSERT INTO `model_role_assignments` (`role`, `model_config_id`, `updated_at`)
SELECT 'title', `id`, (cast(unixepoch('subsecond') * 1000 as integer))
FROM `model_configs`
WHERE `task_model` = 1
LIMIT 1;