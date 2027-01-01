DROP INDEX `model_configs_activeImage_idx`;--> statement-breakpoint
ALTER TABLE `model_configs` ADD `image_default` integer DEFAULT false NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `model_configs_imageDefault_idx` ON `model_configs` (`image_default`) WHERE "model_configs"."image_default" = true;