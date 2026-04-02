CREATE TYPE "public"."claim_status" AS ENUM('ACTIVE', 'REVOKED', 'EXPIRED', 'PENDING_REACTIVATION', 'SUPERSEDED', 'CANCELLED');--> statement-breakpoint
CREATE TABLE "claims" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"perk_id" text NOT NULL,
	"wallet_address" text NOT NULL,
	"chain" integer NOT NULL,
	"token_address" text NOT NULL,
	"attestation_uid" text NOT NULL,
	"tx_hash" text NOT NULL,
	"status" "claim_status" DEFAULT 'ACTIVE' NOT NULL,
	"balance_at_claim" numeric NOT NULL,
	"balance_at_revocation" numeric,
	"claimed_at" timestamp DEFAULT now() NOT NULL,
	"revoked_at" timestamp,
	"revoked_reason" text,
	"revocation_tx_hash" text,
	"reactivation_eligible_at" timestamp,
	"previous_claim_id" text,
	CONSTRAINT "claims_attestation_uid_unique" UNIQUE("attestation_uid")
);
--> statement-breakpoint
CREATE TABLE "partners" (
	"id" text PRIMARY KEY NOT NULL,
	"company_name" text NOT NULL,
	"email" text NOT NULL,
	"website_url" text,
	"publishable_key" text NOT NULL,
	"secret_key_id" text NOT NULL,
	"secret_key_hash" text NOT NULL,
	"webhook_url" text,
	"webhook_secret" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "partners_email_unique" UNIQUE("email"),
	CONSTRAINT "partners_publishable_key_unique" UNIQUE("publishable_key"),
	CONSTRAINT "partners_secret_key_id_unique" UNIQUE("secret_key_id")
);
--> statement-breakpoint
CREATE TABLE "perks" (
	"id" text PRIMARY KEY NOT NULL,
	"partner_id" text NOT NULL,
	"token_address" text NOT NULL,
	"token_symbol" text NOT NULL,
	"chain" integer NOT NULL,
	"min_balance" numeric NOT NULL,
	"min_hold_days" integer DEFAULT 7 NOT NULL,
	"on_chain_perk_id" integer NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"benefit_type" text NOT NULL,
	"benefit_value" text,
	"perk_type" text DEFAULT 'continuous' NOT NULL,
	"max_redemptions" integer,
	"cooldown_days" integer DEFAULT 0 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" text PRIMARY KEY NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "wallet_token_tracking" (
	"id" text PRIMARY KEY NOT NULL,
	"wallet_address" text NOT NULL,
	"token_address" text NOT NULL,
	"chain" integer NOT NULL,
	"first_seen_at" timestamp DEFAULT now() NOT NULL,
	"last_balance_check" numeric,
	"has_active_claim" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "wallets" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"chain" integer NOT NULL,
	"address" text NOT NULL,
	"siwe_proof" text,
	"linked_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "webhook_logs" (
	"id" text PRIMARY KEY NOT NULL,
	"partner_id" text NOT NULL,
	"event" text NOT NULL,
	"payload" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"http_status" integer,
	"response_body" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	"max_attempts" integer DEFAULT 7 NOT NULL,
	"next_retry_at" timestamp,
	"last_attempt_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "claims" ADD CONSTRAINT "claims_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claims" ADD CONSTRAINT "claims_perk_id_perks_id_fk" FOREIGN KEY ("perk_id") REFERENCES "public"."perks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "perks" ADD CONSTRAINT "perks_partner_id_partners_id_fk" FOREIGN KEY ("partner_id") REFERENCES "public"."partners"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wallets" ADD CONSTRAINT "wallets_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "webhook_logs" ADD CONSTRAINT "webhook_logs_partner_id_partners_id_fk" FOREIGN KEY ("partner_id") REFERENCES "public"."partners"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "claims_wallet_token_status_idx" ON "claims" USING btree ("wallet_address","token_address","chain","status");--> statement-breakpoint
CREATE INDEX "claims_user_status_idx" ON "claims" USING btree ("user_id","status");--> statement-breakpoint
CREATE INDEX "claims_attestation_uid_idx" ON "claims" USING btree ("attestation_uid");--> statement-breakpoint
CREATE INDEX "perks_token_chain_idx" ON "perks" USING btree ("token_address","chain");--> statement-breakpoint
CREATE UNIQUE INDEX "wtt_wallet_token_chain_idx" ON "wallet_token_tracking" USING btree ("wallet_address","token_address","chain");--> statement-breakpoint
CREATE INDEX "wtt_active_claim_idx" ON "wallet_token_tracking" USING btree ("has_active_claim");--> statement-breakpoint
CREATE UNIQUE INDEX "wallets_chain_address_idx" ON "wallets" USING btree ("chain","address");--> statement-breakpoint
CREATE INDEX "wallets_user_id_idx" ON "wallets" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "webhook_logs_partner_status_idx" ON "webhook_logs" USING btree ("partner_id","status");--> statement-breakpoint
CREATE INDEX "webhook_logs_status_retry_idx" ON "webhook_logs" USING btree ("status","next_retry_at");