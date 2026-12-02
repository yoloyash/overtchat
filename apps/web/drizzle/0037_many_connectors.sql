DROP INDEX `host_connector_pairings_userId_idx`;--> statement-breakpoint
ALTER TABLE `host_connector_pairings` ADD `connector_id` text REFERENCES host_connectors(id) ON DELETE cascade;--> statement-breakpoint
ALTER TABLE `host_connector_pairings` ADD `adopt_connector_id` text REFERENCES host_connectors(id) ON DELETE cascade;--> statement-breakpoint
ALTER TABLE `host_connector_pairings` ADD `adopt_ssh_alias` text;--> statement-breakpoint
CREATE INDEX `host_connector_pairings_userId_idx` ON `host_connector_pairings` (`user_id`);--> statement-breakpoint
DROP INDEX `host_connectors_userId_idx`;--> statement-breakpoint
CREATE INDEX `host_connectors_userId_idx` ON `host_connectors` (`user_id`);--> statement-breakpoint
UPDATE `agent_hosts` SET `name` = (SELECT `name` FROM `host_connectors` WHERE `host_connectors`.`id` = `agent_hosts`.`connector_id`)
WHERE `transport` = 'local' AND `connector_id` IN (SELECT `id` FROM `host_connectors` WHERE `managed` = 0);
