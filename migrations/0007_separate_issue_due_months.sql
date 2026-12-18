ALTER TABLE `invoice_entries` ADD `due_month` text DEFAULT 'January' NOT NULL;
--> statement-breakpoint
UPDATE `invoice_entries` SET `due_month` = `month`;
