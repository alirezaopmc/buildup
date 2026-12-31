CREATE TABLE "browser_actions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"run_id" uuid,
	"idempotency_key" varchar(255),
	"actor" varchar(16) NOT NULL,
	"action_type" varchar(64) NOT NULL,
	"input" jsonb,
	"output" jsonb,
	"status" varchar(24) DEFAULT 'pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "browser_actions_idempotency_key_unique" UNIQUE("idempotency_key")
);
--> statement-breakpoint
CREATE TABLE "browser_artifacts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"type" varchar(32) NOT NULL,
	"object_storage_key" varchar(512) NOT NULL,
	"content_type" varchar(128) NOT NULL,
	"size" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone,
	CONSTRAINT "browser_artifacts_object_storage_key_unique" UNIQUE("object_storage_key")
);
--> statement-breakpoint
CREATE TABLE "browser_control_leases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"owner" varchar(16) DEFAULT 'agent' NOT NULL,
	"lease_version" integer DEFAULT 1 NOT NULL,
	"expires_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "browser_control_leases_session_id_unique" UNIQUE("session_id")
);
--> statement-breakpoint
CREATE TABLE "browser_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"conversation_id" uuid NOT NULL,
	"worker_id" varchar(128),
	"status" varchar(32) DEFAULT 'starting' NOT NULL,
	"control_owner" varchar(16) DEFAULT 'agent' NOT NULL,
	"current_url" text,
	"page_title" varchar(512),
	"encrypted_storage_state_ref" varchar(512),
	"last_activity_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "browser_workers" (
	"id" varchar(128) PRIMARY KEY NOT NULL,
	"hostname" varchar(255) NOT NULL,
	"internal_url" varchar(500) NOT NULL,
	"status" varchar(24) DEFAULT 'online' NOT NULL,
	"max_sessions" integer DEFAULT 8 NOT NULL,
	"active_sessions" integer DEFAULT 0 NOT NULL,
	"last_heartbeat_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "browser_actions" ADD CONSTRAINT "browser_actions_session_id_browser_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."browser_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "browser_actions" ADD CONSTRAINT "browser_actions_run_id_agent_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."agent_runs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "browser_artifacts" ADD CONSTRAINT "browser_artifacts_session_id_browser_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."browser_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "browser_control_leases" ADD CONSTRAINT "browser_control_leases_session_id_browser_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."browser_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "browser_sessions" ADD CONSTRAINT "browser_sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "browser_sessions" ADD CONSTRAINT "browser_sessions_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "browser_sessions" ADD CONSTRAINT "browser_sessions_worker_id_browser_workers_id_fk" FOREIGN KEY ("worker_id") REFERENCES "public"."browser_workers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "browser_actions_session_created_idx" ON "browser_actions" USING btree ("session_id","created_at");--> statement-breakpoint
CREATE INDEX "browser_artifacts_session_created_idx" ON "browser_artifacts" USING btree ("session_id","created_at");--> statement-breakpoint
CREATE INDEX "browser_sessions_user_id_idx" ON "browser_sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "browser_sessions_conversation_id_idx" ON "browser_sessions" USING btree ("conversation_id");--> statement-breakpoint
CREATE INDEX "browser_sessions_worker_status_idx" ON "browser_sessions" USING btree ("worker_id","status");