-- CreateTable
CREATE TABLE "conversations" (
    "id" UUID NOT NULL,
    "context_type" VARCHAR(20) NOT NULL,
    "context_id" UUID NOT NULL,
    "user_a_id" UUID NOT NULL,
    "user_b_id" UUID NOT NULL,
    "started_by" UUID NOT NULL,
    "last_message_at" TIMESTAMPTZ,
    "a_last_read_at" TIMESTAMPTZ,
    "b_last_read_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "conversations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "direct_messages" (
    "id" UUID NOT NULL,
    "conversation_id" UUID NOT NULL,
    "sender_id" UUID NOT NULL,
    "body" VARCHAR(4000) NOT NULL,
    "removed_at" TIMESTAMPTZ,
    "removed_by" VARCHAR(10),
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "direct_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "direct_message_reports" (
    "id" UUID NOT NULL,
    "message_id" UUID NOT NULL,
    "reporter_id" UUID NOT NULL,
    "reason" VARCHAR(30) NOT NULL,
    "details" VARCHAR(1000),
    "status" VARCHAR(20) NOT NULL DEFAULT 'pending',
    "decided_by" UUID,
    "decided_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "direct_message_reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_blocks" (
    "blocker_id" UUID NOT NULL,
    "blocked_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_blocks_pkey" PRIMARY KEY ("blocker_id","blocked_id")
);

-- CreateIndex
CREATE INDEX "conversations_user_a_id_last_message_at_idx" ON "conversations"("user_a_id", "last_message_at");

-- CreateIndex
CREATE INDEX "conversations_user_b_id_last_message_at_idx" ON "conversations"("user_b_id", "last_message_at");

-- CreateIndex
CREATE UNIQUE INDEX "conversations_context_type_context_id_user_a_id_user_b_id_key" ON "conversations"("context_type", "context_id", "user_a_id", "user_b_id");

-- CreateIndex
CREATE INDEX "direct_messages_conversation_id_created_at_idx" ON "direct_messages"("conversation_id", "created_at");

-- CreateIndex
CREATE INDEX "direct_messages_sender_id_created_at_idx" ON "direct_messages"("sender_id", "created_at");

-- CreateIndex
CREATE INDEX "direct_message_reports_status_created_at_idx" ON "direct_message_reports"("status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "direct_message_reports_message_id_reporter_id_key" ON "direct_message_reports"("message_id", "reporter_id");

-- CreateIndex
CREATE INDEX "user_blocks_blocked_id_idx" ON "user_blocks"("blocked_id");

-- AddForeignKey
ALTER TABLE "direct_messages" ADD CONSTRAINT "direct_messages_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "direct_message_reports" ADD CONSTRAINT "direct_message_reports_message_id_fkey" FOREIGN KEY ("message_id") REFERENCES "direct_messages"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- One row per pair, in a fixed order, about a known kind of thing
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_pair_order_check" CHECK ("user_a_id" < "user_b_id");
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_context_type_check" CHECK ("context_type" IN ('course', 'booking', 'help_request'));
