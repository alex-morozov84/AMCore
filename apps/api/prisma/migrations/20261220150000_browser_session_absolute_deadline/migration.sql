ALTER TABLE "core"."auth_session_families" ADD COLUMN "absoluteUntil" TIMESTAMP(3);
ALTER TABLE "core"."auth_session_families"
  ADD CONSTRAINT "auth_session_family_expiry_before_absolute"
  CHECK ("absoluteUntil" IS NULL OR "expiresAt" <= "absoluteUntil");
