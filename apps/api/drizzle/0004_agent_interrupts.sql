CREATE TABLE "agent_interrupts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"run_id" uuid NOT NULL,
	"conversation_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"browser_session_id" uuid,
	"idempotency_key" varchar(255),
	"type" varchar(32) NOT NULL,
	"status" varchar(24) DEFAULT 'pending' NOT NULL,
	"title" varchar(255) NOT NULL,
	"description" text,
	"input_schema" jsonb NOT NULL,
	"response_ref" jsonb,
	"resolved_at" timestamp with time zone,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "agent_interrupts_idempotency_key_unique" UNIQUE("idempotency_key")
);
--> statement-breakpoint
ALTER TABLE "agent_interrupts" ADD CONSTRAINT "agent_interrupts_run_id_agent_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."agent_runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_interrupts" ADD CONSTRAINT "agent_interrupts_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_interrupts" ADD CONSTRAINT "agent_interrupts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_interrupts" ADD CONSTRAINT "agent_interrupts_browser_session_id_browser_sessions_id_fk" FOREIGN KEY ("browser_session_id") REFERENCES "public"."browser_sessions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agent_interrupts_run_created_idx" ON "agent_interrupts" USING btree ("run_id","created_at");--> statement-breakpoint
CREATE INDEX "agent_interrupts_user_status_idx" ON "agent_interrupts" USING btree ("user_id","status");--> statement-breakpoint
CREATE INDEX "agent_interrupts_conversation_status_idx" ON "agent_interrupts" USING btree ("conversation_id","status");