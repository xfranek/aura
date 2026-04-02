export interface BerkshireDemoEnv {
  host: string;
  port: number;
  publicBaseUrl: string;
  webhookBaseUrl: string;
  backendBaseUrl: string;
  seededPartnerSecretKey: string | null;
  walletAKey: `0x${string}` | null;
  walletBKey: `0x${string}` | null;
  tokenAddress: `0x${string}` | null;
  chainId: number;
}

function optional(key: string, fallback: string): string {
  return process.env[key]?.trim() || fallback;
}

function optionalInt(key: string, fallback: number): number {
  const raw = process.env[key]?.trim();
  if (!raw) return fallback;

  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function optionalAddress(key: string): `0x${string}` | null {
  const value = process.env[key]?.trim();
  if (!value) return null;
  return value as `0x${string}`;
}

export function normalizeBaseUrl(url: string): string {
  return url.endsWith("/") ? url.slice(0, -1) : url;
}

export function loadEnv(): BerkshireDemoEnv {
  const port = optionalInt("BERKSHIRE_DEMO_PORT", 4100);
  const publicBaseUrl = normalizeBaseUrl(
    optional("BERKSHIRE_DEMO_PUBLIC_BASE_URL", `http://localhost:${port}`)
  );

  return {
    host: optional("BERKSHIRE_DEMO_HOST", "0.0.0.0"),
    port,
    publicBaseUrl,
    webhookBaseUrl: normalizeBaseUrl(
      optional("BERKSHIRE_DEMO_WEBHOOK_BASE_URL", publicBaseUrl)
    ),
    backendBaseUrl: normalizeBaseUrl(
      optional("XPERX_BACKEND_BASE_URL", "http://localhost:3000/v1")
    ),
    seededPartnerSecretKey:
      process.env.BERKSHIRE_DEMO_SEEDED_PARTNER_SECRET_KEY?.trim() || null,
    walletAKey:
      optionalAddress("BERKSHIRE_DEMO_WALLET_A_KEY") ??
      optionalAddress("DEMO_WALLET_A_KEY"),
    walletBKey:
      optionalAddress("BERKSHIRE_DEMO_WALLET_B_KEY") ??
      optionalAddress("DEMO_WALLET_B_KEY"),
    tokenAddress:
      optionalAddress("BERKSHIRE_DEMO_TOKEN_ADDRESS") ??
      optionalAddress("DEMO_TOKEN_ADDRESS"),
    chainId: optionalInt("BERKSHIRE_DEMO_CHAIN_ID", optionalInt("DEMO_CHAIN_ID", 763373)),
  };
}
