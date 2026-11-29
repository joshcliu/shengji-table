CREATE TABLE `pilot_moves` (
	`study` text NOT NULL,
	`participant` text NOT NULL,
	`position` text NOT NULL,
	`option_index` integer NOT NULL,
	`cards` text NOT NULL,
	`played_at` integer NOT NULL,
	PRIMARY KEY(`study`, `participant`, `position`)
);
