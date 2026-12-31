CREATE TABLE "sources" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"slug" varchar(64) NOT NULL,
	"pack_id" varchar(64) DEFAULT 'web-dynamic' NOT NULL,
	"name_fa" varchar(160) NOT NULL,
	"name_en" varchar(160) NOT NULL,
	"base_url" text NOT NULL,
	"auth_type" varchar(32) DEFAULT 'user_pass' NOT NULL,
	"status" varchar(32) DEFAULT 'configured' NOT NULL,
	"read_only" boolean DEFAULT true NOT NULL,
	"manifest_version" varchar(32) DEFAULT '1.0.0' NOT NULL,
	"capability_count" integer DEFAULT 0 NOT NULL,
	"route_count" integer DEFAULT 0 NOT NULL,
	"last_synced_at" timestamp with time zone,
	"last_check_latency_ms" integer,
	"last_check_status_code" integer,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "dashboard_pages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"source_id" uuid,
	"slug" varchar(80) NOT NULL,
	"title" varchar(120) NOT NULL,
	"layout_order" integer DEFAULT 0 NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "dashboard_widgets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"page_id" uuid NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"spec" jsonb NOT NULL,
	"query_params" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "read_audit_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid,
	"source_id" uuid,
	"capability_id" varchar(128) NOT NULL,
	"params" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"data_mode" varchar(24) NOT NULL,
	"duration_ms" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "sources" ADD CONSTRAINT "sources_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dashboard_pages" ADD CONSTRAINT "dashboard_pages_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dashboard_pages" ADD CONSTRAINT "dashboard_pages_source_id_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."sources"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dashboard_widgets" ADD CONSTRAINT "dashboard_widgets_page_id_dashboard_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."dashboard_pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "read_audit_logs" ADD CONSTRAINT "read_audit_logs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "read_audit_logs" ADD CONSTRAINT "read_audit_logs_source_id_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."sources"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "sources_user_slug_idx" ON "sources" USING btree ("user_id","slug");--> statement-breakpoint
CREATE INDEX "sources_user_created_idx" ON "sources" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "dashboard_pages_user_slug_idx" ON "dashboard_pages" USING btree ("user_id","slug");--> statement-breakpoint
CREATE INDEX "dashboard_pages_user_order_idx" ON "dashboard_pages" USING btree ("user_id","layout_order");--> statement-breakpoint
CREATE INDEX "dashboard_widgets_page_pos_idx" ON "dashboard_widgets" USING btree ("page_id","position");--> statement-breakpoint
CREATE INDEX "read_audit_logs_user_created_idx" ON "read_audit_logs" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "read_audit_logs_source_created_idx" ON "read_audit_logs" USING btree ("source_id","created_at");
