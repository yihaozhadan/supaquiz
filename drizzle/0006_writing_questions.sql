CREATE TABLE `answer_review` (
	`id` text PRIMARY KEY NOT NULL,
	`attempt_id` text NOT NULL,
	`question_id` text NOT NULL,
	`status` text DEFAULT 'pending_review' NOT NULL,
	`score` real,
	`feedback` text,
	`graded_at` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`attempt_id`) REFERENCES `attempt`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `answer_review_attempt_question_unique` ON `answer_review` (`attempt_id`,`question_id`);--> statement-breakpoint
ALTER TABLE `question` ADD `max_score` integer;--> statement-breakpoint
-- correct_answer is a JSON-mode column: store a JSON-encoded empty string,
-- not a raw '' (which would make drizzle's JSON.parse throw on every read).
UPDATE `question` SET `type` = 'writing', `correct_answer` = '""' WHERE `type` = 'fitb';