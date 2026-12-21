ALTER TABLE `attempt` ADD `correct_count` integer;--> statement-breakpoint
ALTER TABLE `attempt` ADD `max_score` integer;--> statement-breakpoint
ALTER TABLE `question` ADD `score` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `quiz` ADD `scoring_enabled` integer DEFAULT false NOT NULL;