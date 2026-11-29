ALTER TABLE `host_connector_pairings` ADD `linked` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `host_connectors` ADD `via_connector_id` text REFERENCES host_connectors(id) ON DELETE set null;--> statement-breakpoint
ALTER TABLE `host_connectors` ADD `via_ssh_alias` text;