ALTER TABLE "sources" ADD COLUMN IF NOT EXISTS "encrypted_auth_state_ref" varchar(512);
ALTER TABLE "sources" ADD COLUMN IF NOT EXISTS "auth_state_updated_at" timestamp with time zone;
