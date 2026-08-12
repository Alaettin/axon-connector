CREATE TABLE `konnektoren` (
	`id` text PRIMARY KEY NOT NULL,
	`schluessel` text NOT NULL,
	`mandant_id` text NOT NULL,
	`name` text NOT NULL,
	`status` text DEFAULT 'entwurf' NOT NULL,
	`spec_version` text DEFAULT '1.0.0' NOT NULL,
	`app_version` text DEFAULT '1.0.0' NOT NULL,
	`angelegt_am` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`geaendert_am` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`mandant_id`) REFERENCES `mandanten`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `konnektoren_schluessel_unique` ON `konnektoren` (`schluessel`);--> statement-breakpoint
CREATE INDEX `konnektor_mandant` ON `konnektoren` (`mandant_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `konnektor_name_je_mandant` ON `konnektoren` (`mandant_id`,`name`);--> statement-breakpoint
CREATE TABLE `kontingente` (
	`mandant_id` text PRIMARY KEY NOT NULL,
	`max_konnektoren` integer DEFAULT 20 NOT NULL,
	`max_ablage_bytes` integer DEFAULT 2147483648 NOT NULL,
	`max_assets` integer DEFAULT 50000 NOT NULL,
	FOREIGN KEY (`mandant_id`) REFERENCES `mandanten`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `mandanten` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`status` text DEFAULT 'aktiv' NOT NULL,
	`angelegt_am` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `mitgliedschaften` (
	`mandant_id` text NOT NULL,
	`nutzer_id` text NOT NULL,
	`rolle` text DEFAULT 'eigentuemer' NOT NULL,
	`angelegt_am` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	PRIMARY KEY(`mandant_id`, `nutzer_id`),
	FOREIGN KEY (`mandant_id`) REFERENCES `mandanten`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `mitglied_nutzer` ON `mitgliedschaften` (`nutzer_id`);--> statement-breakpoint
CREATE TABLE `zaehler` (
	`mandant_id` text PRIMARY KEY NOT NULL,
	`konnektoren` integer DEFAULT 0 NOT NULL,
	`ablage_bytes` integer DEFAULT 0 NOT NULL,
	`assets` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`mandant_id`) REFERENCES `mandanten`(`id`) ON UPDATE no action ON DELETE cascade
);
