-- CreateEnum
CREATE TYPE "email_token_purpose" AS ENUM ('VERIFY_EMAIL', 'RESET_PASSWORD');
CREATE TYPE "payment_method" AS ENUM ('YAPE', 'PLIN', 'TRANSFER');
CREATE TYPE "payment_status" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- AlterTable users
ALTER TABLE "users"
  ADD COLUMN "premium_until" TIMESTAMPTZ(3),
  ADD COLUMN "email_verified_at" TIMESTAMPTZ(3),
  ADD COLUMN "totp_secret_encrypted" TEXT;

CREATE INDEX "users_premium_until_idx" ON "users"("premium_until");

-- CreateTable refresh_tokens
CREATE TABLE "refresh_tokens" (
  "id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "family_id" UUID NOT NULL,
  "token_hash" CHAR(64) NOT NULL,
  "device_id" UUID,
  "user_agent" VARCHAR(255),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expires_at" TIMESTAMPTZ(3) NOT NULL,
  "revoked_at" TIMESTAMPTZ(3),
  "replaced_by" UUID,
  CONSTRAINT "refresh_tokens_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "refresh_tokens_token_hash_key" ON "refresh_tokens"("token_hash");
CREATE INDEX "refresh_tokens_user_id_revoked_at_idx" ON "refresh_tokens"("user_id", "revoked_at");
CREATE INDEX "refresh_tokens_family_id_idx" ON "refresh_tokens"("family_id");
CREATE INDEX "refresh_tokens_expires_at_idx" ON "refresh_tokens"("expires_at");

ALTER TABLE "refresh_tokens"
  ADD CONSTRAINT "refresh_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "refresh_tokens_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "devices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- CreateTable email_tokens
CREATE TABLE "email_tokens" (
  "id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "purpose" "email_token_purpose" NOT NULL,
  "token_hash" CHAR(64) NOT NULL,
  "expires_at" TIMESTAMPTZ(3) NOT NULL,
  "used_at" TIMESTAMPTZ(3),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "email_tokens_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "email_tokens_token_hash_key" ON "email_tokens"("token_hash");
CREATE INDEX "email_tokens_user_id_purpose_idx" ON "email_tokens"("user_id", "purpose");
CREATE INDEX "email_tokens_expires_at_idx" ON "email_tokens"("expires_at");

ALTER TABLE "email_tokens"
  ADD CONSTRAINT "email_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateTable payment_requests
CREATE TABLE "payment_requests" (
  "id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "plan_months" INTEGER NOT NULL,
  "amount_pen" INTEGER NOT NULL,
  "method" "payment_method" NOT NULL,
  "operation_number" VARCHAR(64) NOT NULL,
  "reference_code" VARCHAR(32) NOT NULL,
  "receipt_key" VARCHAR(255) NOT NULL,
  "status" "payment_status" NOT NULL DEFAULT 'PENDING',
  "reject_reason" VARCHAR(255),
  "reviewed_by" UUID,
  "reviewed_at" TIMESTAMPTZ(3),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "payment_requests_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "payment_requests_reference_code_key" ON "payment_requests"("reference_code");
CREATE UNIQUE INDEX "payment_requests_method_operation_number_key" ON "payment_requests"("method", "operation_number");
CREATE INDEX "payment_requests_user_id_status_created_at_idx" ON "payment_requests"("user_id", "status", "created_at");
CREATE INDEX "payment_requests_status_created_at_idx" ON "payment_requests"("status", "created_at");

ALTER TABLE "payment_requests"
  ADD CONSTRAINT "payment_requests_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "payment_requests_reviewed_by_fkey" FOREIGN KEY ("reviewed_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- CreateTable plans_config
CREATE TABLE "plans_config" (
  "plan" "user_role" NOT NULL,
  "max_height" INTEGER,
  "max_audio_bitrate" INTEGER,
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "plans_config_pkey" PRIMARY KEY ("plan")
);

INSERT INTO "plans_config" ("plan", "max_height", "max_audio_bitrate") VALUES
  ('FREE', 720, 192),
  ('PREMIUM', 4320, 320),
  ('ADMIN', NULL, NULL)
ON CONFLICT ("plan") DO NOTHING;

-- CreateTable audit_log
CREATE TABLE "audit_log" (
  "id" UUID NOT NULL,
  "actor_id" UUID,
  "action" VARCHAR(64) NOT NULL,
  "target" VARCHAR(128) NOT NULL,
  "meta" JSONB,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "audit_log_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "audit_log_actor_id_created_at_idx" ON "audit_log"("actor_id", "created_at");
CREATE INDEX "audit_log_created_at_idx" ON "audit_log"("created_at");

ALTER TABLE "audit_log"
  ADD CONSTRAINT "audit_log_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
