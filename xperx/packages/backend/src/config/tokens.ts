import { ChainId, CHAIN_CONFIG } from "./chains";

export interface TokenConfig {
  symbol: string;
  chain: ChainId;
  address: `0x${string}`;
  decimals: number;
  vaultAddress: `0x${string}` | null;
}

function tokensFromChain(chainId: ChainId): TokenConfig[] {
  const cfg = CHAIN_CONFIG[chainId];
  if (!cfg) return [];
  return Object.entries(cfg.tokens).map(
    ([symbol, { address, decimals, vaultAddress }]) => ({
      symbol,
      chain: chainId,
      address,
      decimals,
      vaultAddress,
    })
  );
}

export const SUPPORTED_TOKENS: TokenConfig[] = [
  ...tokensFromChain(ChainId.INK_SEPOLIA),
];

const tokensByAddress = new Map<string, TokenConfig>();
const tokensBySymbol = new Map<string, TokenConfig>();

for (const token of SUPPORTED_TOKENS) {
  tokensByAddress.set(`${token.chain}:${token.address.toLowerCase()}`, token);
  tokensBySymbol.set(`${token.chain}:${token.symbol}`, token);
}

export function getTokenByAddress(
  address: string,
  chain: number
): TokenConfig | undefined {
  return tokensByAddress.get(`${chain}:${address.toLowerCase()}`);
}

export function getTokenBySymbol(
  symbol: string,
  chain: number
): TokenConfig | undefined {
  return tokensBySymbol.get(`${chain}:${symbol}`);
}

export function buildTokenRegistry(): Map<
  string,
  { symbol: string; decimals: number }
> {
  const registry = new Map<string, { symbol: string; decimals: number }>();
  for (const token of SUPPORTED_TOKENS) {
    registry.set(token.address.toLowerCase(), {
      symbol: token.symbol,
      decimals: token.decimals,
    });
  }
  return registry;
}
