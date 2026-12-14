ALTER TABLE "core"."users" ADD COLUMN "passkeyRegistration" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "core"."auth_session_families" ADD COLUMN "primaryPasskeyId" TEXT,
    ADD COLUMN "primaryPasskeyGeneration" INTEGER;

CREATE TABLE "core"."passkey_policy" (
    "id" TEXT NOT NULL DEFAULT 'platform',
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "generation" INTEGER NOT NULL DEFAULT 0,
    "registrationMode" TEXT NOT NULL DEFAULT 'password',
    "sites" JSONB NOT NULL DEFAULT '{}',
    CONSTRAINT "passkey_policy_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "core"."passkey_subjects" (
    "userId" TEXT NOT NULL,
    "rpId" TEXT NOT NULL,
    "handle" TEXT NOT NULL,
    CONSTRAINT "passkey_subjects_pkey" PRIMARY KEY ("userId", "rpId"),
    CONSTRAINT "passkey_subjects_userId_fkey" FOREIGN KEY ("userId") REFERENCES "core"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "passkey_subjects_handle_key" ON "core"."passkey_subjects"("handle");

CREATE TABLE "core"."passkey_credentials" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "rpId" TEXT NOT NULL,
    "credentialId" TEXT NOT NULL,
    "publicKey" BYTEA NOT NULL,
    "counter" BIGINT NOT NULL DEFAULT 0,
    "transports" TEXT[] NOT NULL,
    "backupEligible" BOOLEAN NOT NULL,
    "backedUp" BOOLEAN NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    CONSTRAINT "passkey_credentials_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "passkey_credentials_userId_fkey" FOREIGN KEY ("userId") REFERENCES "core"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "passkey_credentials_rpId_credentialId_key" ON "core"."passkey_credentials"("rpId", "credentialId");
CREATE INDEX "passkey_credentials_userId_revokedAt_idx" ON "core"."passkey_credentials"("userId", "revokedAt");

CREATE TABLE "core"."passkey_attempts" (
    "id" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "bindingHash" TEXT NOT NULL,
    "browserContext" TEXT NOT NULL,
    "browserRevision" INTEGER NOT NULL,
    "audience" TEXT NOT NULL,
    "generation" INTEGER NOT NULL,
    "origin" TEXT NOT NULL,
    "rpId" TEXT NOT NULL,
    "challenge" TEXT NOT NULL,
    "userId" TEXT,
    "familyId" TEXT,
    "securityVersion" INTEGER,
    "data" JSONB,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "passkey_attempts_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "passkey_attempts_browserContext_purpose_key" ON "core"."passkey_attempts"("browserContext", "purpose");
CREATE INDEX "passkey_attempts_expiresAt_idx" ON "core"."passkey_attempts"("expiresAt");

CREATE TABLE "core"."passkey_mail_intents" (
    "tokenHash" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "emailCanonical" TEXT NOT NULL,
    "locale" TEXT NOT NULL,
    "name" TEXT,
    "userId" TEXT,
    "familyId" TEXT,
    "sourceKeyId" TEXT,
    "securityVersion" INTEGER,
    "origin" TEXT NOT NULL,
    "audience" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "passkey_mail_intents_pkey" PRIMARY KEY ("tokenHash")
);
CREATE INDEX "passkey_mail_intents_emailCanonical_purpose_idx" ON "core"."passkey_mail_intents"("emailCanonical", "purpose");
CREATE INDEX "passkey_mail_intents_userId_idx" ON "core"."passkey_mail_intents"("userId");
CREATE INDEX "passkey_mail_intents_expiresAt_idx" ON "core"."passkey_mail_intents"("expiresAt");
