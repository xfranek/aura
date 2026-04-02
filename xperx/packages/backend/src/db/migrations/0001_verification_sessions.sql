CREATE TYPE "public"."session_status" AS ENUM('pending', 'scanned', 'verifying', 'verified', 'failed', 'expired');--> statement-breakpoint
CREATE TABLE "verification_sessions" (
	"id" text PRIMARY KEY NOT NULL,
	"partner_id" text NOT NULL,
	"perk_id" text,
	"status" "session_status" DEFAULT 'pending' NOT NULL,
	"nonce" text NOT NULL,
	"ttl_seconds" integer DEFAULT 300 NOT NULL,
	"metadata" text,
	"user_id" text,
	"wallet_address" text,
	"chain" integer,
	"claim_id" text,
	"attestation_uid" text,
	"tx_hash" text,
	"error_code" text,
	"error_message" text,
	"expires_at" timestamp NOT NULL,
	"scanned_at" timestamp,
	"verified_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "verification_sessions_nonce_unique" UNIQUE("nonce")
);
--> statement-breakpoint
ALTER TABLE "verification_sessions" ADD CONSTRAINT "verification_sessions_partner_id_partners_id_fk" FOREIGN KEY ("partner_id") REFERENCES "public"."partners"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "verification_sessions" ADD CONSTRAINT "verification_sessions_perk_id_perks_id_fk" FOREIGN KEY ("perk_id") REFERENCES "public"."perks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "verification_sessions" ADD CONSTRAINT "verification_sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "vs_partner_status_idx" ON "verification_sessions" USING btree ("partner_id","status");--> statement-breakpoint
CREATE INDEX "vs_nonce_idx" ON "verification_sessions" USING btree ("nonce");
