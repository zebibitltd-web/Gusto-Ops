-- Additive: a new alert type for "a scheduled job did not run".
ALTER TYPE "AlertType" ADD VALUE IF NOT EXISTS 'SYSTEM_CHECK';
