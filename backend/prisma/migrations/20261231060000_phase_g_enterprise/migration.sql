-- AlterTable
ALTER TABLE "organisations" ADD COLUMN     "kind" VARCHAR(10) NOT NULL DEFAULT 'company';

-- CreateTable
CREATE TABLE "org_sso_connections" (
    "id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "protocol" VARCHAR(10) NOT NULL DEFAULT 'oidc',
    "issuer" VARCHAR(300) NOT NULL,
    "client_id" VARCHAR(300) NOT NULL,
    "client_secret_enc" TEXT NOT NULL,
    "email_domains" TEXT[],
    "auto_join" BOOLEAN NOT NULL DEFAULT true,
    "status" VARCHAR(10) NOT NULL DEFAULT 'disabled',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "org_sso_connections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "org_sso_links" (
    "id" UUID NOT NULL,
    "connection_id" UUID NOT NULL,
    "sub" VARCHAR(255) NOT NULL,
    "user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_login_at" TIMESTAMPTZ,

    CONSTRAINT "org_sso_links_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sso_login_states" (
    "state_hash" VARCHAR(64) NOT NULL,
    "connection_id" UUID NOT NULL,
    "nonce" VARCHAR(64) NOT NULL,
    "verifier" VARCHAR(128) NOT NULL,
    "expires_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "sso_login_states_pkey" PRIMARY KEY ("state_hash")
);

-- CreateTable
CREATE TABLE "sso_login_codes" (
    "code_hash" VARCHAR(64) NOT NULL,
    "user_id" UUID NOT NULL,
    "connection_id" UUID NOT NULL,
    "expires_at" TIMESTAMPTZ NOT NULL,
    "used_at" TIMESTAMPTZ,

    CONSTRAINT "sso_login_codes_pkey" PRIMARY KEY ("code_hash")
);

-- CreateTable
CREATE TABLE "org_scim_tokens" (
    "id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "token_hash" VARCHAR(64) NOT NULL,
    "label" VARCHAR(80) NOT NULL,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_used_at" TIMESTAMPTZ,
    "revoked_at" TIMESTAMPTZ,

    CONSTRAINT "org_scim_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "org_scim_users" (
    "id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "external_id" VARCHAR(255),
    "user_name" VARCHAR(254) NOT NULL,
    "state" VARCHAR(10) NOT NULL DEFAULT 'active',
    "made_by_scim" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "org_scim_users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "org_billing_profiles" (
    "org_id" UUID NOT NULL,
    "legal_name" VARCHAR(200) NOT NULL,
    "tin" VARCHAR(20),
    "vat_registered" BOOLEAN NOT NULL DEFAULT false,
    "address" VARCHAR(300),
    "billing_email" VARCHAR(254),
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "org_billing_profiles_pkey" PRIMARY KEY ("org_id")
);

-- CreateTable
CREATE TABLE "org_invoices" (
    "id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "number" VARCHAR(30),
    "period_start" DATE NOT NULL,
    "period_end" DATE NOT NULL,
    "seats" INTEGER NOT NULL,
    "unit_price_cents" INTEGER NOT NULL,
    "subtotal_cents" INTEGER NOT NULL,
    "vat_rate_bp" INTEGER NOT NULL,
    "vat_cents" INTEGER NOT NULL,
    "total_cents" INTEGER NOT NULL,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'ETB',
    "buyer" JSONB NOT NULL,
    "seller" JSONB,
    "status" VARCHAR(10) NOT NULL DEFAULT 'draft',
    "issued_at" TIMESTAMPTZ,
    "due_on" DATE,
    "paid_at" TIMESTAMPTZ,
    "payment_ref" VARCHAR(120),
    "void_reason" VARCHAR(300),
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "org_invoices_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "org_sso_connections_org_id_key" ON "org_sso_connections"("org_id");

-- CreateIndex
CREATE INDEX "org_sso_links_user_id_idx" ON "org_sso_links"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "org_sso_links_connection_id_sub_key" ON "org_sso_links"("connection_id", "sub");

-- CreateIndex
CREATE INDEX "sso_login_states_expires_at_idx" ON "sso_login_states"("expires_at");

-- CreateIndex
CREATE INDEX "sso_login_codes_expires_at_idx" ON "sso_login_codes"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "org_scim_tokens_token_hash_key" ON "org_scim_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "org_scim_tokens_org_id_idx" ON "org_scim_tokens"("org_id");

-- CreateIndex
CREATE UNIQUE INDEX "org_scim_users_org_id_user_id_key" ON "org_scim_users"("org_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "org_scim_users_org_id_external_id_key" ON "org_scim_users"("org_id", "external_id");

-- CreateIndex
CREATE UNIQUE INDEX "org_invoices_number_key" ON "org_invoices"("number");

-- CreateIndex
CREATE INDEX "org_invoices_org_id_period_start_idx" ON "org_invoices"("org_id", "period_start");

-- AddForeignKey
ALTER TABLE "org_sso_connections" ADD CONSTRAINT "org_sso_connections_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organisations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "org_sso_links" ADD CONSTRAINT "org_sso_links_connection_id_fkey" FOREIGN KEY ("connection_id") REFERENCES "org_sso_connections"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "org_sso_links" ADD CONSTRAINT "org_sso_links_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "org_scim_tokens" ADD CONSTRAINT "org_scim_tokens_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organisations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "org_scim_users" ADD CONSTRAINT "org_scim_users_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organisations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "org_scim_users" ADD CONSTRAINT "org_scim_users_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

