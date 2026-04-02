import { resolve } from "node:path";

export interface DemoEnv {
  host: string;
  port: number;
  publicBaseUrl: string | null;
  dbPath: string;
  backendBaseUrl: string;
  seededPartnerSecretKey: string | null;
  rpcUrl: string | null;
  walletAKey: string | null;
  walletBKey: string | null;
  tokenAddress: string | null;
  chainId: number;
}

function optional(key: string, fallback: string): string {
  return process.env[key]?.trim() || fallback;
}

function optionalInt(key: string, fallback: number): number {
  const value = process.env[key]?.trim();
  if (!value) return fallback;

  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function optionalSecret(key: string): string | null {
  const value = process.env[key]?.trim();
  return value ? value : null;
}

export function normalizeBaseUrl(url: string): string {
  return url.endsWith("/") ? url.slice(0, -1) : url;
}

export function normalizeOrigin(url: string): string {
  return url.endsWith("/") ? url.slice(0, -1) : url;
}

export function loadEnv(): DemoEnv {
  const publicBaseUrl = optionalSecret("PARTNER_DEMO_PUBLIC_BASE_URL");
  const dbPath = optional("PARTNER_DEMO_DB_PATH", "./data/partner-demo.sqlite");

  return {
    host: optional("PARTNER_DEMO_HOST", "0.0.0.0"),
    port: optionalInt("PARTNER_DEMO_PORT", 4000),
    publicBaseUrl: publicBaseUrl ? normalizeOrigin(publicBaseUrl) : null,
    dbPath: resolve(process.cwd(), dbPath),
    backendBaseUrl: normalizeBaseUrl(
      optional("XPERX_BACKEND_BASE_URL", "http://localhost:3000/v1")
    ),
    seededPartnerSecretKey: optionalSecret("DEMO_SEEDED_PARTNER_SECRET_KEY"),
    rpcUrl: optionalSecret("DEMO_RPC_URL"),
    walletAKey: optionalSecret("DEMO_WALLET_A_KEY"),
    walletBKey: optionalSecret("DEMO_WALLET_B_KEY"),
    tokenAddress: optionalSecret("DEMO_TOKEN_ADDRESS"),
    chainId: optionalInt("DEMO_CHAIN_ID", 763373),
  };
}

export function resolvePublicBaseUrl(env: DemoEnv, requestUrl: URL): string {
  if (env.publicBaseUrl) {
    return env.publicBaseUrl;
  }

  return normalizeOrigin(requestUrl.origin);
}
