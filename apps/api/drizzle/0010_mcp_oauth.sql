ALTER TABLE "mcp_credentials" ADD COLUMN IF NOT EXISTS "auth_type" varchar(16) DEFAULT 'token' NOT NULL;
ALTER TABLE "mcp_credentials" ADD COLUMN IF NOT EXISTS "encrypted_refresh_token" text;
ALTER TABLE "mcp_credentials" ADD COLUMN IF NOT EXISTS "token_expires_at" timestamp with time zone;
ALTER TABLE "mcp_credentials" ADD COLUMN IF NOT EXISTS "oauth_token_endpoint" text;
ALTER TABLE "mcp_credentials" ADD COLUMN IF NOT EXISTS "oauth_revocation_endpoint" text;
ALTER TABLE "mcp_credentials" ADD COLUMN IF NOT EXISTS "oauth_resource" text;
ALTER TABLE "mcp_credentials" ADD COLUMN IF NOT EXISTS "oauth_client_id" text;
ALTER TABLE "mcp_credentials" ADD COLUMN IF NOT EXISTS "oauth_scopes" jsonb;

CREATE TABLE IF NOT EXISTS "mcp_oauth_states" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"state" varchar(128) NOT NULL,
	"user_id" uuid NOT NULL,
	"server_id" uuid NOT NULL,
	"locale" varchar(8) DEFAULT 'fa' NOT NULL,
	"code_verifier_encrypted" text NOT NULL,
	"authorization_server" text NOT NULL,
	"token_endpoint" text NOT NULL,
	"revocation_endpoint" text,
	"resource" text NOT NULL,
	"client_id" text NOT NULL,
	"redirect_uri" text NOT NULL,
	"scopes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"consumed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mcp_oauth_states_state_unique" UNIQUE("state")
);
DO $$ BEGIN
 ALTER TABLE "mcp_oauth_states" ADD CONSTRAINT "mcp_oauth_states_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
DO $$ BEGIN
 ALTER TABLE "mcp_oauth_states" ADD CONSTRAINT "mcp_oauth_states_server_id_mcp_servers_id_fk" FOREIGN KEY ("server_id") REFERENCES "public"."mcp_servers"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
CREATE INDEX IF NOT EXISTS "mcp_oauth_states_user_server_idx" ON "mcp_oauth_states" USING btree ("user_id","server_id");
CREATE INDEX IF NOT EXISTS "mcp_oauth_states_expires_idx" ON "mcp_oauth_states" USING btree ("expires_at");
