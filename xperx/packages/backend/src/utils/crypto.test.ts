import { describe, expect, test } from "bun:test";
import {
  generateApiKey,
  parseApiKey,
  hashSecret,
  verifySecret,
  generateWebhookSecret,
  generateNonce,
} from "./crypto";

describe("generateApiKey", () => {
  test("generates key with correct prefix format", () => {
    const key = generateApiKey("sk_live");
    expect(key).toStartWith("sk_live_");
    expect(key).toContain(".");
  });

  test("generates key with sk_test prefix", () => {
    const key = generateApiKey("sk_test");
    expect(key).toStartWith("sk_test_");
  });

  test("generates key with pk_live prefix", () => {
    const key = generateApiKey("pk_live");
    expect(key).toStartWith("pk_live_");
  });

  test("generates key with pk_test prefix", () => {
    const key = generateApiKey("pk_test");
    expect(key).toStartWith("pk_test_");
  });

  test("generates unique keys each time", () => {
    const key1 = generateApiKey("sk_live");
    const key2 = generateApiKey("sk_live");
    expect(key1).not.toBe(key2);
  });

  test("keyId is 16 hex chars (8 bytes)", () => {
    const key = generateApiKey("sk_live");
    const parsed = parseApiKey(key)!;
    expect(parsed.keyId).toMatch(/^[0-9a-f]{16}$/);
  });

  test("secret is 48 hex chars (24 bytes)", () => {
    const key = generateApiKey("sk_live");
    const parsed = parseApiKey(key)!;
    expect(parsed.secret).toMatch(/^[0-9a-f]{48}$/);
  });
});

describe("parseApiKey", () => {
  test("parses valid sk_live key", () => {
    const result = parseApiKey("sk_live_abcdef0123456789.secretsecretsecretsecretsecretsecretsecretsecret00");
    expect(result).toEqual({
      keyId: "abcdef0123456789",
      secret: "secretsecretsecretsecretsecretsecretsecretsecret00",
    });
  });

  test("parses valid sk_test key", () => {
    const result = parseApiKey("sk_test_abcdef0123456789.secret123");
    expect(result).toEqual({
      keyId: "abcdef0123456789",
      secret: "secret123",
    });
  });

  test("parses valid pk_live key", () => {
    const result = parseApiKey("pk_live_aabbccdd.eeffgghh");
    expect(result).toEqual({
      keyId: "aabbccdd",
      secret: "eeffgghh",
    });
  });

  test("parses valid pk_test key", () => {
    const result = parseApiKey("pk_test_aabbccdd.eeffgghh");
    expect(result).toEqual({
      keyId: "aabbccdd",
      secret: "eeffgghh",
    });
  });

  test("returns null for unknown prefix", () => {
    expect(parseApiKey("unknown_prefix_abc.def")).toBeNull();
  });

  test("returns null for missing dot separator", () => {
    expect(parseApiKey("sk_live_abcdef0123456789secret")).toBeNull();
  });

  test("returns null for empty keyId", () => {
    expect(parseApiKey("sk_live_.secret")).toBeNull();
  });

  test("returns null for empty secret", () => {
    expect(parseApiKey("sk_live_keyid.")).toBeNull();
  });

  test("returns null for empty string", () => {
    expect(parseApiKey("")).toBeNull();
  });

  test("returns null for just prefix", () => {
    expect(parseApiKey("sk_live_")).toBeNull();
  });

  test("roundtrips with generateApiKey", () => {
    const key = generateApiKey("sk_live");
    const parsed = parseApiKey(key);
    expect(parsed).not.toBeNull();
    expect(parsed!.keyId).toBeTruthy();
    expect(parsed!.secret).toBeTruthy();
    // Reconstruct
    expect(`sk_live_${parsed!.keyId}.${parsed!.secret}`).toBe(key);
  });
});

describe("hashSecret / verifySecret", () => {
  test("hash can be verified with original secret", async () => {
    const secret = "my-super-secret";
    const hash = await hashSecret(secret);
    const matches = await verifySecret(secret, hash);
    expect(matches).toBe(true);
  });

  test("hash does NOT match wrong secret", async () => {
    const hash = await hashSecret("correct-secret");
    const matches = await verifySecret("wrong-secret", hash);
    expect(matches).toBe(false);
  });

  test("generates different hashes for same input (bcrypt salt)", async () => {
    const hash1 = await hashSecret("same-secret");
    const hash2 = await hashSecret("same-secret");
    expect(hash1).not.toBe(hash2);
    // But both should verify
    expect(await verifySecret("same-secret", hash1)).toBe(true);
    expect(await verifySecret("same-secret", hash2)).toBe(true);
  });
});

describe("generateWebhookSecret", () => {
  test("starts with whsec_ prefix", () => {
    const secret = generateWebhookSecret();
    expect(secret).toStartWith("whsec_");
  });

  test("has 64 hex chars after prefix (32 bytes)", () => {
    const secret = generateWebhookSecret();
    const hex = secret.replace("whsec_", "");
    expect(hex).toMatch(/^[0-9a-f]{64}$/);
  });

  test("generates unique secrets", () => {
    const s1 = generateWebhookSecret();
    const s2 = generateWebhookSecret();
    expect(s1).not.toBe(s2);
  });
});

describe("generateNonce", () => {
  test("returns 32 hex chars (16 bytes)", () => {
    const nonce = generateNonce();
    expect(nonce).toMatch(/^[0-9a-f]{32}$/);
  });

  test("generates unique nonces", () => {
    const n1 = generateNonce();
    const n2 = generateNonce();
    expect(n1).not.toBe(n2);
  });
});
