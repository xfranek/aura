function required(key: string): string {
  const value = process.env[key];
  if (!value) {
    throw new Error(`Missing required environment variable: ${key}`);
  }
  return value;
}

function optional(key: string, defaultValue: string): string {
  return process.env[key] || defaultValue;
}

function requiredInt(key: string): number {
  return parseInt(required(key), 10);
}

function optionalInt(key: string, defaultValue: number): number {
  const value = process.env[key];
  return value ? parseInt(value, 10) : defaultValue;
}

function requiredAddress(key: string): `0x${string}` {
  const value = required(key);
  if (!value.startsWith("0x")) {
    throw new Error(`${key} must start with 0x`);
  }
  return value as `0x${string}`;
}

export const env = {
  APP_PORT: optionalInt("PORT", 0) || optionalInt("APP_PORT", 3000),
  APP_HOST: optional("APP_HOST", "0.0.0.0"),
  NODE_ENV: optional("NODE_ENV", "development"),

  DATABASE_URL: required("DATABASE_URL"),
  REDIS_URL: optional("REDIS_URL", "redis://localhost:6379"),

  CHAIN_ID: optionalInt("CHAIN_ID", 763373),
  RPC_URL: required("RPC_URL"),

  ATTESTATION_SIGNER_PRIVATE_KEY: requiredAddress("ATTESTATION_SIGNER_PRIVATE_KEY"),

  JWT_SECRET: required("JWT_SECRET"),
  JWT_EXPIRES_IN: optional("JWT_EXPIRES_IN", "24h"),

  BACKEND_WEBHOOK_SECRET: required("BACKEND_WEBHOOK_SECRET"),

  ACTIVE_CACHE_TTL_SECONDS: optionalInt("ACTIVE_CACHE_TTL_SECONDS", 30),
  INACTIVE_CACHE_TTL_SECONDS: optionalInt("INACTIVE_CACHE_TTL_SECONDS", 300),

  SWAGGER_ENABLED: optional("SWAGGER_ENABLED", "true") === "true",

  DISABLE_EMBEDDED_WATCHER:
    optional("DISABLE_EMBEDDED_WATCHER", "false") === "true",
} as const;
