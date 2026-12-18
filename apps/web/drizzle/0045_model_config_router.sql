ALTER TABLE `model_configs` ADD `is_router` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX `model_configs_router_idx` ON `model_configs` (`is_router`) WHERE `is_router` = 1;
--> statement-breakpoint
INSERT INTO `model_configs` (
  `id`, `label`, `model_type`, `provider_id`, `api_format`, `base_url`, `model`,
  `tool_calling_enabled`, `enabled`, `task_model`, `credential_scope`, `is_router`,
  `sort_order`, `created_at`, `updated_at`
)
SELECT
  'router', 'Auto', 'chat', 'custom', 'openai-chat', 'http://router.local/v1', 'router',
  0, 1, 0, 'shared', 1,
  -1, (cast(unixepoch('subsecond') * 1000 as integer)), (cast(unixepoch('subsecond') * 1000 as integer))
WHERE NOT EXISTS (SELECT 1 FROM `model_configs` WHERE `id` = 'router' OR `is_router` = 1);
