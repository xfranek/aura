ALTER TABLE "perks"
ADD COLUMN IF NOT EXISTS "activation_mode" text DEFAULT 'auto' NOT NULL;
