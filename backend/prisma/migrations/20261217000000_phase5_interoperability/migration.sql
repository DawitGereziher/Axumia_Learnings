-- Phase 5: interoperability (see docs/phases/PHASE_5.md)

-- AlterTable
ALTER TABLE "course_lessons" ADD COLUMN     "package_id" UUID;

-- CreateTable
CREATE TABLE "lti_platforms" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "issuer" TEXT NOT NULL,
    "client_id" TEXT NOT NULL,
    "auth_login_url" TEXT NOT NULL,
    "auth_token_url" TEXT NOT NULL,
    "jwks_url" TEXT NOT NULL,
    "token_audience" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lti_platforms_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lti_deployments" (
    "id" UUID NOT NULL,
    "platform_id" UUID NOT NULL,
    "deployment_id" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lti_deployments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lti_platform_courses" (
    "platform_id" UUID NOT NULL,
    "course_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lti_platform_courses_pkey" PRIMARY KEY ("platform_id","course_id")
);

-- CreateTable
CREATE TABLE "lti_login_states" (
    "id" UUID NOT NULL,
    "state_hash" TEXT NOT NULL,
    "nonce_hash" TEXT NOT NULL,
    "platform_id" UUID NOT NULL,
    "target_link_uri" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ NOT NULL,
    "used_at" TIMESTAMPTZ,

    CONSTRAINT "lti_login_states_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lti_user_links" (
    "id" UUID NOT NULL,
    "platform_id" UUID NOT NULL,
    "sub" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_launch_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lti_user_links_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lti_contexts" (
    "id" UUID NOT NULL,
    "platform_id" UUID NOT NULL,
    "context_id" TEXT NOT NULL,
    "deployment_id" TEXT NOT NULL,
    "title" TEXT,
    "label" TEXT,
    "nrps_url" TEXT,
    "ags_lineitems_url" TEXT,
    "ags_scopes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lti_contexts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lti_resource_links" (
    "id" UUID NOT NULL,
    "platform_id" UUID NOT NULL,
    "context_id" UUID,
    "resource_link_id" TEXT NOT NULL,
    "course_id" UUID NOT NULL,
    "lesson_id" UUID,
    "title" TEXT,
    "lineitem_url" TEXT,
    "ags_scopes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lti_resource_links_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lti_launch_codes" (
    "code_hash" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "resource_link_id" UUID,
    "deep_link_id" UUID,
    "cookieless" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ NOT NULL,
    "used_at" TIMESTAMPTZ,

    CONSTRAINT "lti_launch_codes_pkey" PRIMARY KEY ("code_hash")
);

-- CreateTable
CREATE TABLE "lti_deep_link_requests" (
    "id" UUID NOT NULL,
    "platform_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "deployment_id" TEXT NOT NULL,
    "return_url" TEXT NOT NULL,
    "data" TEXT,
    "accept_multiple" BOOLEAN NOT NULL DEFAULT false,
    "accept_line_item" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ NOT NULL,
    "used_at" TIMESTAMPTZ,

    CONSTRAINT "lti_deep_link_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lti_grade_links" (
    "id" UUID NOT NULL,
    "resource_link_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "platform_sub" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lti_grade_links_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lti_score_outbox" (
    "id" UUID NOT NULL,
    "grade_link_id" UUID NOT NULL,
    "payload" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "next_attempt_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_error" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sent_at" TIMESTAMPTZ,

    CONSTRAINT "lti_score_outbox_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lti_enrollments" (
    "platform_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "course_id" UUID NOT NULL,
    "purchase_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lti_enrollments_pkey" PRIMARY KEY ("platform_id","user_id","course_id")
);

-- CreateTable
CREATE TABLE "xapi_statements" (
    "id" UUID NOT NULL,
    "user_id" UUID,
    "course_id" UUID,
    "verb_id" TEXT NOT NULL,
    "object_id" TEXT NOT NULL,
    "registration" UUID,
    "source" TEXT NOT NULL DEFAULT 'axumia',
    "statement" JSONB NOT NULL,
    "stored_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "forwarded_at" TIMESTAMPTZ,
    "forward_attempts" INTEGER NOT NULL DEFAULT 0,
    "next_attempt_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_error" TEXT,

    CONSTRAINT "xapi_statements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "content_packages" (
    "id" UUID NOT NULL,
    "course_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "storage_prefix" TEXT NOT NULL,
    "launch_path" TEXT NOT NULL,
    "activity_id" TEXT,
    "launch_parameters" TEXT,
    "move_on" TEXT,
    "mastery_score" DECIMAL(5,4),
    "file_count" INTEGER NOT NULL,
    "total_bytes" BIGINT NOT NULL,
    "manifest" JSONB NOT NULL,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "content_packages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "package_launches" (
    "token_hash" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "lesson_id" UUID NOT NULL,
    "package_id" UUID NOT NULL,
    "attempt_id" UUID NOT NULL,
    "auth_token_hash" TEXT,
    "fetched_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "package_launches_pkey" PRIMARY KEY ("token_hash")
);

-- CreateTable
CREATE TABLE "package_attempts" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "lesson_id" UUID NOT NULL,
    "package_id" UUID NOT NULL,
    "registration" UUID NOT NULL,
    "cmi" JSONB NOT NULL DEFAULT '{}',
    "state_documents" JSONB NOT NULL DEFAULT '{}',
    "completion_status" TEXT NOT NULL DEFAULT 'not attempted',
    "success_status" TEXT NOT NULL DEFAULT 'unknown',
    "score_scaled" DECIMAL(5,4),
    "total_time_s" INTEGER NOT NULL DEFAULT 0,
    "completed_at" TIMESTAMPTZ,
    "satisfied_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "package_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "lti_platforms_issuer_client_id_key" ON "lti_platforms"("issuer", "client_id");

-- CreateIndex
CREATE UNIQUE INDEX "lti_deployments_platform_id_deployment_id_key" ON "lti_deployments"("platform_id", "deployment_id");

-- CreateIndex
CREATE UNIQUE INDEX "lti_login_states_state_hash_key" ON "lti_login_states"("state_hash");

-- CreateIndex
CREATE INDEX "lti_login_states_expires_at_idx" ON "lti_login_states"("expires_at");

-- CreateIndex
CREATE INDEX "lti_user_links_user_id_idx" ON "lti_user_links"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "lti_user_links_platform_id_sub_key" ON "lti_user_links"("platform_id", "sub");

-- CreateIndex
CREATE UNIQUE INDEX "lti_contexts_platform_id_context_id_key" ON "lti_contexts"("platform_id", "context_id");

-- CreateIndex
CREATE INDEX "lti_resource_links_course_id_idx" ON "lti_resource_links"("course_id");

-- CreateIndex
CREATE UNIQUE INDEX "lti_resource_links_platform_id_resource_link_id_key" ON "lti_resource_links"("platform_id", "resource_link_id");

-- CreateIndex
CREATE INDEX "lti_launch_codes_expires_at_idx" ON "lti_launch_codes"("expires_at");

-- CreateIndex
CREATE INDEX "lti_grade_links_user_id_idx" ON "lti_grade_links"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "lti_grade_links_resource_link_id_user_id_key" ON "lti_grade_links"("resource_link_id", "user_id");

-- CreateIndex
CREATE INDEX "lti_score_outbox_status_next_attempt_at_idx" ON "lti_score_outbox"("status", "next_attempt_at");

-- CreateIndex
CREATE INDEX "xapi_statements_user_id_stored_at_idx" ON "xapi_statements"("user_id", "stored_at");

-- CreateIndex
CREATE INDEX "xapi_statements_course_id_stored_at_idx" ON "xapi_statements"("course_id", "stored_at");

-- CreateIndex
CREATE INDEX "xapi_statements_registration_idx" ON "xapi_statements"("registration");

-- CreateIndex
CREATE INDEX "xapi_statements_forwarded_at_next_attempt_at_idx" ON "xapi_statements"("forwarded_at", "next_attempt_at");

-- CreateIndex
CREATE INDEX "content_packages_course_id_idx" ON "content_packages"("course_id");

-- CreateIndex
CREATE UNIQUE INDEX "package_launches_auth_token_hash_key" ON "package_launches"("auth_token_hash");

-- CreateIndex
CREATE INDEX "package_launches_expires_at_idx" ON "package_launches"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "package_attempts_registration_key" ON "package_attempts"("registration");

-- CreateIndex
CREATE UNIQUE INDEX "package_attempts_user_id_package_id_key" ON "package_attempts"("user_id", "package_id");

-- AddForeignKey
ALTER TABLE "course_lessons" ADD CONSTRAINT "course_lessons_package_id_fkey" FOREIGN KEY ("package_id") REFERENCES "content_packages"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lti_deployments" ADD CONSTRAINT "lti_deployments_platform_id_fkey" FOREIGN KEY ("platform_id") REFERENCES "lti_platforms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lti_platform_courses" ADD CONSTRAINT "lti_platform_courses_platform_id_fkey" FOREIGN KEY ("platform_id") REFERENCES "lti_platforms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lti_platform_courses" ADD CONSTRAINT "lti_platform_courses_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lti_login_states" ADD CONSTRAINT "lti_login_states_platform_id_fkey" FOREIGN KEY ("platform_id") REFERENCES "lti_platforms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lti_user_links" ADD CONSTRAINT "lti_user_links_platform_id_fkey" FOREIGN KEY ("platform_id") REFERENCES "lti_platforms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lti_user_links" ADD CONSTRAINT "lti_user_links_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lti_contexts" ADD CONSTRAINT "lti_contexts_platform_id_fkey" FOREIGN KEY ("platform_id") REFERENCES "lti_platforms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lti_resource_links" ADD CONSTRAINT "lti_resource_links_platform_id_fkey" FOREIGN KEY ("platform_id") REFERENCES "lti_platforms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lti_resource_links" ADD CONSTRAINT "lti_resource_links_context_id_fkey" FOREIGN KEY ("context_id") REFERENCES "lti_contexts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lti_resource_links" ADD CONSTRAINT "lti_resource_links_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lti_resource_links" ADD CONSTRAINT "lti_resource_links_lesson_id_fkey" FOREIGN KEY ("lesson_id") REFERENCES "course_lessons"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lti_launch_codes" ADD CONSTRAINT "lti_launch_codes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lti_launch_codes" ADD CONSTRAINT "lti_launch_codes_resource_link_id_fkey" FOREIGN KEY ("resource_link_id") REFERENCES "lti_resource_links"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lti_launch_codes" ADD CONSTRAINT "lti_launch_codes_deep_link_id_fkey" FOREIGN KEY ("deep_link_id") REFERENCES "lti_deep_link_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lti_deep_link_requests" ADD CONSTRAINT "lti_deep_link_requests_platform_id_fkey" FOREIGN KEY ("platform_id") REFERENCES "lti_platforms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lti_deep_link_requests" ADD CONSTRAINT "lti_deep_link_requests_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lti_grade_links" ADD CONSTRAINT "lti_grade_links_resource_link_id_fkey" FOREIGN KEY ("resource_link_id") REFERENCES "lti_resource_links"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lti_grade_links" ADD CONSTRAINT "lti_grade_links_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lti_score_outbox" ADD CONSTRAINT "lti_score_outbox_grade_link_id_fkey" FOREIGN KEY ("grade_link_id") REFERENCES "lti_grade_links"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lti_enrollments" ADD CONSTRAINT "lti_enrollments_platform_id_fkey" FOREIGN KEY ("platform_id") REFERENCES "lti_platforms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lti_enrollments" ADD CONSTRAINT "lti_enrollments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lti_enrollments" ADD CONSTRAINT "lti_enrollments_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lti_enrollments" ADD CONSTRAINT "lti_enrollments_purchase_id_fkey" FOREIGN KEY ("purchase_id") REFERENCES "course_purchases"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "xapi_statements" ADD CONSTRAINT "xapi_statements_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content_packages" ADD CONSTRAINT "content_packages_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "package_launches" ADD CONSTRAINT "package_launches_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "package_launches" ADD CONSTRAINT "package_launches_lesson_id_fkey" FOREIGN KEY ("lesson_id") REFERENCES "course_lessons"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "package_launches" ADD CONSTRAINT "package_launches_package_id_fkey" FOREIGN KEY ("package_id") REFERENCES "content_packages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "package_launches" ADD CONSTRAINT "package_launches_attempt_id_fkey" FOREIGN KEY ("attempt_id") REFERENCES "package_attempts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "package_attempts" ADD CONSTRAINT "package_attempts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "package_attempts" ADD CONSTRAINT "package_attempts_lesson_id_fkey" FOREIGN KEY ("lesson_id") REFERENCES "course_lessons"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "package_attempts" ADD CONSTRAINT "package_attempts_package_id_fkey" FOREIGN KEY ("package_id") REFERENCES "content_packages"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ── Checks ───────────────────────────────────────────────────────────────────
ALTER TABLE "lti_platforms" ADD CONSTRAINT "lti_platforms_urls_https"
  CHECK ("auth_login_url" ~ '^https?://' AND "auth_token_url" ~ '^https?://' AND "jwks_url" ~ '^https?://');
ALTER TABLE "lti_score_outbox" ADD CONSTRAINT "lti_score_outbox_status_check"
  CHECK ("status" IN ('pending', 'sent', 'failed'));
ALTER TABLE "xapi_statements" ADD CONSTRAINT "xapi_statements_source_check"
  CHECK ("source" IN ('axumia', 'cmi5'));
ALTER TABLE "content_packages" ADD CONSTRAINT "content_packages_kind_check"
  CHECK ("kind" IN ('scorm12', 'scorm2004', 'cmi5'));
ALTER TABLE "content_packages" ADD CONSTRAINT "content_packages_move_on_check"
  CHECK ("move_on" IS NULL OR "move_on" IN ('Completed', 'Passed', 'CompletedAndPassed', 'CompletedOrPassed', 'NotApplicable'));
ALTER TABLE "content_packages" ADD CONSTRAINT "content_packages_mastery_check"
  CHECK ("mastery_score" IS NULL OR ("mastery_score" >= 0 AND "mastery_score" <= 1));
ALTER TABLE "package_attempts" ADD CONSTRAINT "package_attempts_score_check"
  CHECK ("score_scaled" IS NULL OR ("score_scaled" >= -1 AND "score_scaled" <= 1));
ALTER TABLE "course_lessons" ADD CONSTRAINT "course_lessons_package_matches_type"
  CHECK (("content_type" = 'package') = ("package_id" IS NOT NULL)) NOT VALID;
ALTER TABLE "lti_launch_codes" ADD CONSTRAINT "lti_launch_codes_one_target"
  CHECK (("resource_link_id" IS NULL) <> ("deep_link_id" IS NULL));
