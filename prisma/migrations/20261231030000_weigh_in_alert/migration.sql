-- Weigh-in overdue alert (replaces the feed-log block). Additive.
ALTER TYPE "AlertType" ADD VALUE IF NOT EXISTS 'WEIGH_IN_OVERDUE';
