CREATE TABLE `rounds` (
	`id` text PRIMARY KEY NOT NULL,
	`room_code` text NOT NULL,
	`payload` text NOT NULL,
	`completed_at` integer NOT NULL
);
