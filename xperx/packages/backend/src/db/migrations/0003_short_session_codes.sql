ALTER TABLE "verification_sessions" ADD COLUMN "short_code" text;--> statement-breakpoint
CREATE INDEX "vs_short_code_idx" ON "verification_sessions" USING btree ("short_code");
