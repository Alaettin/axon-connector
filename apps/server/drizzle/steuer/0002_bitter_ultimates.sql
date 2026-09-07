ALTER TABLE `mandanten` ADD `organisation_id` text;--> statement-breakpoint
CREATE UNIQUE INDEX `mandanten_organisation_id_unique` ON `mandanten` (`organisation_id`);