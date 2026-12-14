CREATE TABLE `verlauf` (
	`id` text PRIMARY KEY NOT NULL,
	`konnektor_id` text NOT NULL,
	`zeitpunkt` integer NOT NULL,
	`wer` text NOT NULL,
	`art` text NOT NULL,
	`angaben` text DEFAULT '{}' NOT NULL
);
--> statement-breakpoint
CREATE INDEX `verlauf_zeit` ON `verlauf` (`konnektor_id`,`zeitpunkt`);