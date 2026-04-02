import crypto from "crypto";
import bcrypt from "bcryptjs";

export function generateApiKey(
  prefix:
    | "pk_live"
    | "sk_live"
    | "pk_test"
    | "sk_test"
    | "ck_live"
    | "ck_test"
): string {
  const keyId = crypto.randomBytes(8).toString("hex");
  const secret = crypto.randomBytes(24).toString("hex");
  return `${prefix}_${keyId}.${secret}`;
}

/**
 * Extract the keyId and secret from an API key in `prefix_keyId.secret` format.
 * Returns null if the key doesn't match the expected format.
 */
export function parseApiKey(apiKey: string): {
  keyId: string;
  secret: string;
} | null {
  // Strip prefix (e.g. "sk_live_") to get "keyId.secret"
  const prefixMatch = apiKey.match(
    /^(?:sk_live_|sk_test_|pk_live_|pk_test_|ck_live_|ck_test_)(.+)$/
  );
  if (!prefixMatch) return null;

  const dotIndex = prefixMatch[1].indexOf(".");
  if (dotIndex === -1) return null;

  const keyId = prefixMatch[1].slice(0, dotIndex);
  const secret = prefixMatch[1].slice(dotIndex + 1);
  if (!keyId || !secret) return null;

  return { keyId, secret };
}

export async function hashSecret(secret: string): Promise<string> {
  return bcrypt.hash(secret, 12);
}

export async function verifySecret(
  secret: string,
  hash: string
): Promise<boolean> {
  return bcrypt.compare(secret, hash);
}

export function generateWebhookSecret(): string {
  return `whsec_${crypto.randomBytes(32).toString("hex")}`;
}

export function generateNonce(): string {
  return crypto.randomBytes(16).toString("hex");
}
