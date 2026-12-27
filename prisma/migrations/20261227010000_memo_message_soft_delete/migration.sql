-- Removing a memo message blanks its text and leaves a placeholder in the thread.
-- Additive and nullable: existing messages are untouched.
ALTER TABLE "MemoMessage" ADD COLUMN "deletedAt" TIMESTAMP(3);
ALTER TABLE "MemoMessage" ADD COLUMN "deletedById" TEXT;
