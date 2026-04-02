import { existsSync, readFileSync } from "fs";
import { dirname, isAbsolute, resolve } from "path";
import { fileURLToPath } from "url";

export interface CastarTokenDeployment {
  token: `0x${string}`;
  vault: `0x${string}`;
  feed: `0x${string}`;
  price: number;
  ltv: number;
  liquidationLtv: number;
}

export interface CastarDeployments {
  chainId?: string;
  rpc?: string;
  tokens?: Record<string, CastarTokenDeployment>;
}

export interface CastarXStockConfig {
  castarSymbol: string;
  xperxSymbol: string;
  tokenAddress: `0x${string}`;
  vaultAddress: `0x${string}` | null;
  decimals: number;
}

function normalizeXPerxSymbol(symbol: string): string {
  return symbol === "AAPL" ? "xAPPL" : `x${symbol}`;
}

function candidateRoots(startDir: string): string[] {
  const roots: string[] = [];
  let current = resolve(startDir);

  for (let depth = 0; depth < 8; depth += 1) {
    roots.push(current);
    const parent = resolve(current, "..");
    if (parent === current) break;
    current = parent;
  }

  return roots;
}

function candidatePaths(configuredPath?: string): string[] {
  const paths = new Set<string>();
  const moduleDir = dirname(fileURLToPath(import.meta.url));
  const starts = [process.cwd(), moduleDir];

  if (configuredPath) {
    if (isAbsolute(configuredPath)) {
      paths.add(configuredPath);
    } else {
      for (const start of starts) {
        paths.add(resolve(start, configuredPath));
      }
    }
  }

  for (const start of starts) {
    for (const root of candidateRoots(start)) {
      paths.add(resolve(root, "backend/deployments.json"));
    }
  }

  return [...paths];
}

export function resolveCastarDeploymentsPath(): string | null {
  const configuredPath = process.env.CASTAR_DEPLOYMENTS_PATH;
  for (const candidate of candidatePaths(configuredPath)) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

export function loadCastarDeployments(): CastarDeployments | null {
  const path = resolveCastarDeploymentsPath();
  if (!path) return null;
  return JSON.parse(readFileSync(path, "utf-8")) as CastarDeployments;
}

export function getCastarXStockConfigs(): Record<string, CastarXStockConfig> {
  const deployments = loadCastarDeployments();

  return Object.entries(deployments?.tokens ?? {}).reduce<
    Record<string, CastarXStockConfig>
  >((acc, [symbol, config]) => {
    const xperxSymbol = normalizeXPerxSymbol(symbol);
    acc[xperxSymbol] = {
      castarSymbol: symbol,
      xperxSymbol,
      tokenAddress: config.token,
      vaultAddress: config.vault ?? null,
      decimals: 18,
    };
    return acc;
  }, {});
}
