CREATE TABLE `player_presence` (
	`room_code` text NOT NULL,
	`player_key` text NOT NULL,
	`last_seen` integer NOT NULL,
	PRIMARY KEY(`room_code`, `player_key`)
);
