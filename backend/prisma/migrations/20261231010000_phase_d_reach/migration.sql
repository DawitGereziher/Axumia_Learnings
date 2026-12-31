-- Phase D: data saver, reminders, Telegram and SMS (docs/REACH.md)
-- CreateTable
CREATE TABLE "reach_settings" (
    "user_id" UUID NOT NULL,
    "data_saver" BOOLEAN NOT NULL DEFAULT false,
    "saver_mode" VARCHAR(10) NOT NULL DEFAULT 'low',
    "reminder_channel" VARCHAR(10) NOT NULL DEFAULT 'none',
    "reminder_hour" INTEGER NOT NULL DEFAULT 18,
    "last_reminded_at" TIMESTAMPTZ,
    "sms_phone" VARCHAR(20),
    "sms_phone_verified_at" TIMESTAMPTZ,
    "sms_code_hash" VARCHAR(64),
    "sms_code_expires_at" TIMESTAMPTZ,
    "sms_code_attempts" INTEGER NOT NULL DEFAULT 0,
    "telegram_chat_id" BIGINT,
    "telegram_username" VARCHAR(64),
    "telegram_linked_at" TIMESTAMPTZ,
    "telegram_code_hash" VARCHAR(64),
    "telegram_code_expires" TIMESTAMPTZ,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "reach_settings_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "channel_prompts" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "channel" VARCHAR(10) NOT NULL,
    "kind" VARCHAR(10) NOT NULL,
    "session_id" UUID,
    "item_ref" VARCHAR(80),
    "sent_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "answered_at" TIMESTAMPTZ,
    "is_correct" BOOLEAN,

    CONSTRAINT "channel_prompts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "reach_settings_telegram_chat_id_key" ON "reach_settings"("telegram_chat_id");

-- CreateIndex
CREATE UNIQUE INDEX "reach_settings_telegram_code_hash_key" ON "reach_settings"("telegram_code_hash");

-- CreateIndex
CREATE INDEX "reach_settings_reminder_channel_reminder_hour_idx" ON "reach_settings"("reminder_channel", "reminder_hour");

-- CreateIndex
CREATE INDEX "channel_prompts_user_id_channel_sent_at_idx" ON "channel_prompts"("user_id", "channel", "sent_at");

-- CreateIndex
CREATE INDEX "channel_prompts_channel_sent_at_idx" ON "channel_prompts"("channel", "sent_at");

