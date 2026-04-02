CREATE TABLE "clients" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"secret_key_id" text NOT NULL,
	"secret_key_hash" text NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "clients_slug_unique" UNIQUE("slug"),
	CONSTRAINT "clients_secret_key_id_unique" UNIQUE("secret_key_id")
);
--> statement-breakpoint
CREATE TABLE "client_users" (
	"id" text PRIMARY KEY NOT NULL,
	"client_id" text NOT NULL,
	"user_id" text NOT NULL,
	"external_user_id" text NOT NULL,
	"wallet_address" text NOT NULL,
	"chain" integer NOT NULL,
	"metadata" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "client_users" ADD CONSTRAINT "client_users_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_users" ADD CONSTRAINT "client_users_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "perks" ADD COLUMN "eligibility_source" text DEFAULT 'wallet' NOT NULL;--> statement-breakpoint
ALTER TABLE "perks" ADD COLUMN "vault_address" text;--> statement-breakpoint
ALTER TABLE "perks" ADD COLUMN "balance_method" text DEFAULT 'balanceOf' NOT NULL;--> statement-breakpoint
ALTER TABLE "wallet_token_tracking" ADD COLUMN "wallet_balance" numeric DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "wallet_token_tracking" ADD COLUMN "vault_balance" numeric DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "wallet_token_tracking" ADD COLUMN "effective_balance" numeric DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "wallet_token_tracking" ADD COLUMN "vault_address" text;--> statement-breakpoint
ALTER TABLE "wallet_token_tracking" ADD COLUMN "balance_method" text DEFAULT 'balanceOf' NOT NULL;--> statement-breakpoint
ALTER TABLE "wallet_token_tracking" ADD COLUMN "last_synced_at" timestamp;--> statement-breakpoint
CREATE UNIQUE INDEX "client_users_client_external_idx" ON "client_users" USING btree ("client_id","external_user_id");--> statement-breakpoint
CREATE INDEX "client_users_user_id_idx" ON "client_users" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "client_users_wallet_chain_idx" ON "client_users" USING btree ("wallet_address","chain");--> statement-breakpoint
