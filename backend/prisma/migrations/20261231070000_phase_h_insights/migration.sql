-- CreateTable
CREATE TABLE "feature_flags" (
    "key" VARCHAR(60) NOT NULL,
    "description" VARCHAR(300) NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "rollout_pct" INTEGER NOT NULL DEFAULT 0,
    "audience" VARCHAR(12) NOT NULL DEFAULT 'all',
    "variants" JSONB,
    "primary_metric" VARCHAR(40),
    "started_at" TIMESTAMPTZ,
    "updated_by" UUID,
    "updated_at" TIMESTAMPTZ NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "feature_flags_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "experiment_exposures" (
    "flag_key" VARCHAR(60) NOT NULL,
    "user_id" UUID NOT NULL,
    "variant" VARCHAR(40) NOT NULL,
    "first_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "experiment_exposures_pkey" PRIMARY KEY ("flag_key","user_id")
);

-- CreateTable
CREATE TABLE "metric_daily" (
    "day" DATE NOT NULL,
    "metric" VARCHAR(40) NOT NULL,
    "value" DOUBLE PRECISION NOT NULL,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "metric_daily_pkey" PRIMARY KEY ("day","metric")
);

-- CreateTable
CREATE TABLE "learning_nudges" (
    "user_id" UUID NOT NULL,
    "course_id" UUID NOT NULL,
    "sent_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "learning_nudges_pkey" PRIMARY KEY ("user_id","course_id")
);

-- CreateIndex
CREATE INDEX "experiment_exposures_flag_key_variant_idx" ON "experiment_exposures"("flag_key", "variant");

-- CreateIndex
CREATE INDEX "learning_nudges_sent_at_idx" ON "learning_nudges"("sent_at");

-- AddForeignKey
ALTER TABLE "experiment_exposures" ADD CONSTRAINT "experiment_exposures_flag_key_fkey" FOREIGN KEY ("flag_key") REFERENCES "feature_flags"("key") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "experiment_exposures" ADD CONSTRAINT "experiment_exposures_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "learning_nudges" ADD CONSTRAINT "learning_nudges_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

