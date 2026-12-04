-- Add pendingEmail to users
ALTER TABLE "users" ADD COLUMN "pendingEmail" VARCHAR(254);
CREATE UNIQUE INDEX "users_pendingEmail_key" ON "users"("pendingEmail");

-- Add CHANGE_EMAIL to CodePurpose enum
ALTER TYPE "CodePurpose" ADD VALUE 'CHANGE_EMAIL';
