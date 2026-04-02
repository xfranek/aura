// Test environment setup — loaded before all test files via bunfig.toml preload.
// Sets required env vars so that config/env.ts doesn't throw on import.

process.env.DATABASE_URL ??= "postgres://test:test@localhost:5432/test";
process.env.REDIS_URL ??= "redis://localhost:6379";
process.env.RPC_URL ??= "https://rpc-gel-sepolia.inkonchain.com";
process.env.ATTESTATION_SIGNER_PRIVATE_KEY ??=
  "0x0000000000000000000000000000000000000000000000000000000000000001";
process.env.JWT_SECRET ??= "test-jwt-secret-for-unit-tests-only";
process.env.BACKEND_WEBHOOK_SECRET ??= "test-webhook-secret";
