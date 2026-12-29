CREATE TABLE `admins` (
	`id` text PRIMARY KEY NOT NULL,
	`username` text NOT NULL,
	`email` text NOT NULL,
	`password` text NOT NULL,
	`mobile` integer NOT NULL,
	`login_attempts` integer DEFAULT 0 NOT NULL,
	`lock_until` integer,
	`last_otp_sent_at` integer,
	`refresh_token` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `admins_username_unique` ON `admins` (`username`);--> statement-breakpoint
CREATE UNIQUE INDEX `admins_email_unique` ON `admins` (`email`);--> statement-breakpoint
CREATE TABLE `clarity_stats` (
	`id` text PRIMARY KEY NOT NULL,
	`date` text NOT NULL,
	`sessions` integer DEFAULT 0 NOT NULL,
	`visitors` integer DEFAULT 0 NOT NULL,
	`bot_sessions` integer DEFAULT 0 NOT NULL,
	`last_synced_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `clarity_stats_date_unique` ON `clarity_stats` (`date`);--> statement-breakpoint
CREATE TABLE `inquiries` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`phone` text NOT NULL,
	`product_name` text NOT NULL,
	`customization_notes` text DEFAULT '' NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`ip` text DEFAULT 'unknown' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `inquiries_status_idx` ON `inquiries` (`status`);--> statement-breakpoint
CREATE INDEX `inquiries_ip_created_idx` ON `inquiries` (`ip`,`created_at`);--> statement-breakpoint
CREATE TABLE `metal_rates` (
	`id` text PRIMARY KEY NOT NULL,
	`singleton` text DEFAULT 'current' NOT NULL,
	`gold_rate_per_gram` real DEFAULT 0 NOT NULL,
	`silver_rate_per_gram` real DEFAULT 0 NOT NULL,
	`platinum_rate_per_gram` real DEFAULT 0 NOT NULL,
	`source` text DEFAULT 'goldapi',
	`updated_by` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `metal_rates_singleton_unique` ON `metal_rates` (`singleton`);--> statement-breakpoint
CREATE TABLE `otps` (
	`id` text PRIMARY KEY NOT NULL,
	`email` text NOT NULL,
	`code` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `otps_email_idx` ON `otps` (`email`);--> statement-breakpoint
CREATE TABLE `products` (
	`id` text PRIMARY KEY NOT NULL,
	`product_name` text NOT NULL,
	`price` real NOT NULL,
	`category` text NOT NULL,
	`purity` text,
	`description` text NOT NULL,
	`discount` real DEFAULT 0 NOT NULL,
	`offer_price` real DEFAULT 0 NOT NULL,
	`offertime` integer,
	`image_url` text NOT NULL,
	`featured` integer DEFAULT false NOT NULL,
	`pricing_mode` text DEFAULT 'manual' NOT NULL,
	`metal` text DEFAULT '' NOT NULL,
	`metal_weight` real DEFAULT 0 NOT NULL,
	`labour_cost` real DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `products_created_at_idx` ON `products` (`created_at`);--> statement-breakpoint
CREATE INDEX `products_featured_idx` ON `products` (`featured`);--> statement-breakpoint
CREATE INDEX `products_pricing_metal_idx` ON `products` (`pricing_mode`,`metal`);--> statement-breakpoint
CREATE TABLE `reviews` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text,
	`name` text NOT NULL,
	`product` text NOT NULL,
	`text` text NOT NULL,
	`rating` real NOT NULL,
	`approved` integer DEFAULT false NOT NULL,
	`featured` integer DEFAULT false NOT NULL,
	`source_review_id` text,
	`author_image` text,
	`author_url` text,
	`review_date` integer,
	`review_url` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `reviews_source_review_id_unique` ON `reviews` (`source_review_id`);--> statement-breakpoint
CREATE INDEX `reviews_approved_idx` ON `reviews` (`approved`);--> statement-breakpoint
CREATE INDEX `reviews_featured_idx` ON `reviews` (`featured`);--> statement-breakpoint
CREATE INDEX `reviews_created_at_idx` ON `reviews` (`created_at`);--> statement-breakpoint
CREATE TABLE `search_index` (
	`id` text PRIMARY KEY NOT NULL,
	`keyword` text NOT NULL,
	`category` text NOT NULL,
	`product_ref_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`product_ref_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `search_index_product_ref_id_unique` ON `search_index` (`product_ref_id`);--> statement-breakpoint
CREATE INDEX `search_index_keyword_idx` ON `search_index` (`keyword`);--> statement-breakpoint
CREATE TABLE `showcases` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`gender` text DEFAULT 'All' NOT NULL,
	`min_age` integer DEFAULT 18 NOT NULL,
	`max_age` integer DEFAULT 60 NOT NULL,
	`homepage_zone` text DEFAULT 'None' NOT NULL,
	`description` text,
	`product_ids` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `showcases_homepage_zone_idx` ON `showcases` (`homepage_zone`);--> statement-breakpoint
CREATE TABLE `site_contents` (
	`id` text PRIMARY KEY NOT NULL,
	`key` text NOT NULL,
	`value` text NOT NULL,
	`page` text,
	`section` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `site_contents_key_unique` ON `site_contents` (`key`);--> statement-breakpoint
CREATE TABLE `site_images` (
	`id` text PRIMARY KEY NOT NULL,
	`key` text NOT NULL,
	`image_url` text NOT NULL,
	`media_type` text DEFAULT 'image' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `site_images_key_unique` ON `site_images` (`key`);--> statement-breakpoint
CREATE TABLE `visit_logs` (
	`id` text PRIMARY KEY NOT NULL,
	`date` text NOT NULL,
	`count` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `visit_logs_date_unique` ON `visit_logs` (`date`);