CREATE TABLE `app_error_logs` (
	`id` text PRIMARY KEY NOT NULL,
	`source` text NOT NULL,
	`severity` text DEFAULT 'error' NOT NULL,
	`message` text NOT NULL,
	`stack` text,
	`route` text NOT NULL,
	`status_code` integer,
	`browser_family` text,
	`os_family` text,
	`app_version` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `app_error_logs_created_at_idx` ON `app_error_logs` (`created_at`);--> statement-breakpoint
ALTER TABLE `user` ADD `privacy_accepted_at` integer;--> statement-breakpoint
ALTER TABLE `user` ADD `privacy_policy_version` text;