CREATE TABLE `account` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`provider_id` text NOT NULL,
	`user_id` text NOT NULL,
	`access_token` text,
	`refresh_token` text,
	`id_token` text,
	`access_token_expires_at` integer,
	`refresh_token_expires_at` integer,
	`scope` text,
	`password` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `account_user_id_idx` ON `account` (`user_id`);--> statement-breakpoint
CREATE TABLE `birthday_gifts` (
	`id` text PRIMARY KEY NOT NULL,
	`member_id` text NOT NULL,
	`year` integer NOT NULL,
	`bought` integer DEFAULT false NOT NULL,
	`bought_at` text,
	`handed_over` integer DEFAULT false NOT NULL,
	`handed_over_at` text,
	`note` text,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`member_id`) REFERENCES `members`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `birthday_gifts_member_year_idx` ON `birthday_gifts` (`member_id`,`year`);--> statement-breakpoint
CREATE TABLE `dues_assessments` (
	`id` text PRIMARY KEY NOT NULL,
	`member_id` text NOT NULL,
	`year` integer NOT NULL,
	`tariff` text NOT NULL,
	`amount_due_cents` integer NOT NULL,
	`notes` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`member_id`) REFERENCES `members`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`year`) REFERENCES `dues_settings`(`year`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE UNIQUE INDEX `dues_assessments_member_year_idx` ON `dues_assessments` (`member_id`,`year`);--> statement-breakpoint
CREATE TABLE `dues_payments` (
	`id` text PRIMARY KEY NOT NULL,
	`assessment_id` text NOT NULL,
	`member_id` text NOT NULL,
	`year` integer NOT NULL,
	`amount_cents` integer NOT NULL,
	`paid_at` text NOT NULL,
	`method` text DEFAULT 'bank_transfer' NOT NULL,
	`reference` text,
	`recorded_by_user_id` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`assessment_id`) REFERENCES `dues_assessments`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`member_id`) REFERENCES `members`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`recorded_by_user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `dues_payments_assessment_idx` ON `dues_payments` (`assessment_id`);--> statement-breakpoint
CREATE INDEX `dues_payments_member_year_idx` ON `dues_payments` (`member_id`,`year`);--> statement-breakpoint
CREATE TABLE `dues_settings` (
	`year` integer PRIMARY KEY NOT NULL,
	`full_amount_cents` integer NOT NULL,
	`reduced_amount_cents` integer NOT NULL,
	`passive_amount_cents` integer NOT NULL,
	`notes` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `invitations` (
	`id` text PRIMARY KEY NOT NULL,
	`token_hash` text NOT NULL,
	`email` text NOT NULL,
	`member_id` text NOT NULL,
	`role` text DEFAULT 'member' NOT NULL,
	`invited_by_user_id` text,
	`expires_at` integer NOT NULL,
	`accepted_at` integer,
	`revoked_at` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`member_id`) REFERENCES `members`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`invited_by_user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `invitations_token_hash_unique` ON `invitations` (`token_hash`);--> statement-breakpoint
CREATE INDEX `invitations_member_id_idx` ON `invitations` (`member_id`);--> statement-breakpoint
CREATE INDEX `invitations_email_idx` ON `invitations` (`email`);--> statement-breakpoint
CREATE TABLE `member_status_history` (
	`id` text PRIMARY KEY NOT NULL,
	`member_id` text NOT NULL,
	`from_status` text,
	`to_status` text NOT NULL,
	`effective_date` text NOT NULL,
	`reason` text,
	`changed_by_user_id` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`member_id`) REFERENCES `members`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`changed_by_user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `member_status_history_member_idx` ON `member_status_history` (`member_id`);--> statement-breakpoint
CREATE TABLE `members` (
	`id` text PRIMARY KEY NOT NULL,
	`member_number` text,
	`status` text DEFAULT 'trial' NOT NULL,
	`first_name` text NOT NULL,
	`last_name` text NOT NULL,
	`name_tag` text,
	`voice_group` text,
	`email` text,
	`phone` text,
	`address` text,
	`birthday` text,
	`chocolate_wish` text,
	`photo_consent` integer DEFAULT false NOT NULL,
	`tariff` text DEFAULT 'full' NOT NULL,
	`payment_interval` text DEFAULT 'yearly' NOT NULL,
	`joined_at` text,
	`left_at` text,
	`scarf_issued` integer DEFAULT false NOT NULL,
	`scarf_returned_at` text,
	`folder_issued` integer DEFAULT false NOT NULL,
	`folder_returned_at` text,
	`last_outreach_at` integer,
	`last_outreach_note` text,
	`notes` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `members_member_number_unique` ON `members` (`member_number`);--> statement-breakpoint
CREATE UNIQUE INDEX `members_email_unique` ON `members` (`email`);--> statement-breakpoint
CREATE INDEX `members_status_idx` ON `members` (`status`);--> statement-breakpoint
CREATE INDEX `members_voice_group_idx` ON `members` (`voice_group`);--> statement-breakpoint
CREATE TABLE `rehearsal_attendance` (
	`id` text PRIMARY KEY NOT NULL,
	`rehearsal_id` text NOT NULL,
	`member_id` text NOT NULL,
	`rsvp_status` text DEFAULT 'none' NOT NULL,
	`rsvp_note` text,
	`rsvp_updated_at` integer,
	`checked_in_at` integer,
	`checkin_method` text,
	`checked_in_by_user_id` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`rehearsal_id`) REFERENCES `rehearsals`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`member_id`) REFERENCES `members`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`checked_in_by_user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `rehearsal_attendance_unique_idx` ON `rehearsal_attendance` (`rehearsal_id`,`member_id`);--> statement-breakpoint
CREATE INDEX `rehearsal_attendance_member_idx` ON `rehearsal_attendance` (`member_id`);--> statement-breakpoint
CREATE TABLE `rehearsals` (
	`id` text PRIMARY KEY NOT NULL,
	`rehearsal_date` text NOT NULL,
	`start_time` text DEFAULT '19:00' NOT NULL,
	`end_time` text DEFAULT '21:00' NOT NULL,
	`title` text DEFAULT 'Donnerstagsprobe' NOT NULL,
	`location` text,
	`status` text DEFAULT 'scheduled' NOT NULL,
	`qr_token` text NOT NULL,
	`checkin_opens_at` integer NOT NULL,
	`checkin_closes_at` integer NOT NULL,
	`notes` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `rehearsals_rehearsal_date_unique` ON `rehearsals` (`rehearsal_date`);--> statement-breakpoint
CREATE UNIQUE INDEX `rehearsals_qr_token_unique` ON `rehearsals` (`qr_token`);--> statement-breakpoint
CREATE INDEX `rehearsals_date_idx` ON `rehearsals` (`rehearsal_date`);--> statement-breakpoint
CREATE TABLE `session` (
	`id` text PRIMARY KEY NOT NULL,
	`expires_at` integer NOT NULL,
	`token` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`ip_address` text,
	`user_agent` text,
	`user_id` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `session_token_unique` ON `session` (`token`);--> statement-breakpoint
CREATE INDEX `session_user_id_idx` ON `session` (`user_id`);--> statement-breakpoint
CREATE TABLE `user` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`email` text NOT NULL,
	`email_verified` integer DEFAULT false NOT NULL,
	`image` text,
	`role` text DEFAULT 'member' NOT NULL,
	`member_id` text,
	`banned` integer DEFAULT false NOT NULL,
	`ban_reason` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`member_id`) REFERENCES `members`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `user_email_unique` ON `user` (`email`);--> statement-breakpoint
CREATE UNIQUE INDEX `user_member_id_unique` ON `user` (`member_id`);--> statement-breakpoint
CREATE TABLE `verification` (
	`id` text PRIMARY KEY NOT NULL,
	`identifier` text NOT NULL,
	`value` text NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer,
	`updated_at` integer
);
--> statement-breakpoint
CREATE INDEX `verification_identifier_idx` ON `verification` (`identifier`);