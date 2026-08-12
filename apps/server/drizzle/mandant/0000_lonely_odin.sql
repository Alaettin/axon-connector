CREATE TABLE `abrufe` (
	`id` text PRIMARY KEY NOT NULL,
	`konnektor_id` text NOT NULL,
	`zeitpunkt` integer NOT NULL,
	`endpunkt` text NOT NULL,
	`item_id` text,
	`status` integer NOT NULL,
	`dauer_ms` integer NOT NULL,
	`grund` text
);
--> statement-breakpoint
CREATE INDEX `abruf_zeit` ON `abrufe` (`konnektor_id`,`zeitpunkt`);--> statement-breakpoint
CREATE TABLE `abrufe_tage` (
	`konnektor_id` text NOT NULL,
	`tag` text NOT NULL,
	`anzahl` integer DEFAULT 0 NOT NULL,
	`fehler` integer DEFAULT 0 NOT NULL,
	`dauer_summe_ms` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`konnektor_id`, `tag`)
);
--> statement-breakpoint
CREATE TABLE `dateien` (
	`id` text PRIMARY KEY NOT NULL,
	`konnektor_id` text NOT NULL,
	`name` text NOT NULL,
	`mime_type` text DEFAULT 'application/octet-stream' NOT NULL,
	`groesse` integer NOT NULL,
	`hash` text,
	`inhalt` blob,
	`angelegt_am` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `datei_konnektor` ON `dateien` (`konnektor_id`);--> statement-breakpoint
CREATE INDEX `datei_hash` ON `dateien` (`hash`);--> statement-breakpoint
CREATE TABLE `ebenen` (
	`konnektor_id` text NOT NULL,
	`level` integer NOT NULL,
	`name` text NOT NULL,
	PRIMARY KEY(`konnektor_id`, `level`)
);
--> statement-breakpoint
CREATE TABLE `eigenschaften` (
	`id` text PRIMARY KEY NOT NULL,
	`konnektor_id` text NOT NULL,
	`property_id` text NOT NULL,
	`name` text DEFAULT '' NOT NULL,
	`beschreibung` text DEFAULT '' NOT NULL,
	`typ` text DEFAULT 'property' NOT NULL,
	`mlp` integer DEFAULT false NOT NULL,
	`filter` text DEFAULT '{}' NOT NULL,
	`semantic_ids` text DEFAULT '[]' NOT NULL,
	`sortierung` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE INDEX `eigenschaft_property` ON `eigenschaften` (`konnektor_id`,`property_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `eigenschaft_je_konnektor` ON `eigenschaften` (`konnektor_id`,`property_id`);--> statement-breakpoint
CREATE TABLE `inhalte` (
	`hash` text PRIMARY KEY NOT NULL,
	`groesse` integer NOT NULL,
	`verweise` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE `items` (
	`id` text PRIMARY KEY NOT NULL,
	`konnektor_id` text NOT NULL,
	`item_id` text NOT NULL,
	`hierarchie_pfad` text DEFAULT '[]' NOT NULL,
	`sortierung` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `item_je_konnektor` ON `items` (`konnektor_id`,`item_id`);--> statement-breakpoint
CREATE TABLE `knoten` (
	`id` text PRIMARY KEY NOT NULL,
	`konnektor_id` text NOT NULL,
	`eltern_id` text,
	`level` integer NOT NULL,
	`name` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `knoten_konnektor` ON `knoten` (`konnektor_id`);--> statement-breakpoint
CREATE INDEX `knoten_eltern` ON `knoten` (`eltern_id`);--> statement-breakpoint
CREATE TABLE `werte` (
	`id` text PRIMARY KEY NOT NULL,
	`konnektor_id` text NOT NULL,
	`item_id` text NOT NULL,
	`property_id` text NOT NULL,
	`sprache` text DEFAULT '' NOT NULL,
	`wert` text DEFAULT '' NOT NULL,
	`weg` text DEFAULT 'wert' NOT NULL,
	`datei_id` text
);
--> statement-breakpoint
CREATE INDEX `wert_heiss` ON `werte` (`konnektor_id`,`item_id`,`property_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `wert_je_sprache` ON `werte` (`konnektor_id`,`item_id`,`property_id`,`sprache`);