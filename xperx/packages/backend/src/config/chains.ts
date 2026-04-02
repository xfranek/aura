import { defineChain } from "viem";
import { getCastarXStockConfigs } from "./castar-deployments";

export enum ChainId {
  INK = 57073,
  INK_SEPOLIA = 763373,
}

export const inkSepolia = defineChain({
  id: ChainId.INK_SEPOLIA,
  name: "INK Sepolia",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: {
    default: { http: ["https://rpc-gel-sepolia.inkonchain.com"] },
  },
  testnet: true,
});

export const ink = defineChain({
  id: ChainId.INK,
  name: "INK",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: {
    default: { http: ["https://rpc-gel.inkonchain.com"] },
  },
});

export interface ChainConfig {
  chain: ReturnType<typeof defineChain>;
  easAddress: `0x${string}`;
  schemaRegistryAddress: `0x${string}`;
  schemaUID: `0x${string}`;
  resolverAddress: `0x${string}`;
  verifierAddress: `0x${string}`;
  blockTime: number;
  finalityConfirmations: number;
  tokens: Record<
    string,
    {
      address: `0x${string}`;
      decimals: number;
      vaultAddress: `0x${string}` | null;
    }
  >;
}

function addr(envKey: string, fallback: string): `0x${string}` {
  return (process.env[envKey] || fallback) as `0x${string}`;
}

function localTokens(): ChainConfig["tokens"] {
  const override = process.env.LOCAL_MOCK_TOKEN_ADDRESS;
  if (override) {
    const a = override as `0x${string}`;
    return {
      xTSLA: { address: a, decimals: 18, vaultAddress: null },
      xAPPL: { address: a, decimals: 18, vaultAddress: null },
    };
  }

  const sharedTokens = getCastarXStockConfigs();
  if (Object.keys(sharedTokens).length > 0) {
    return Object.values(sharedTokens).reduce<ChainConfig["tokens"]>((acc, token) => {
      acc[token.xperxSymbol] = {
        address: token.tokenAddress,
        decimals: token.decimals,
        vaultAddress: token.vaultAddress,
      };
      return acc;
    }, {});
  }

  console.warn(
    "[xPerx config] No shared xStock deployments found. Set CASTAR_DEPLOYMENTS_PATH to backend/deployments.json."
  );
  return {};
}

export const CHAIN_CONFIG: Record<number, ChainConfig> = {
  [ChainId.INK_SEPOLIA]: {
    chain: inkSepolia,
    easAddress: "0x4200000000000000000000000000000000000021",
    schemaRegistryAddress: "0x4200000000000000000000000000000000000020",
    schemaUID: addr(
      "LOCAL_SCHEMA_UID",
      "0xe30e6534812980939201c1646ccd56fa0b8e52a4a645dfde99248b78fdcec2cf",
    ),
    resolverAddress: addr(
      "LOCAL_RESOLVER_ADDRESS",
      "0xfaf1e7512Bffb1454EE8E30529E2044e09F0DAA1",
    ),
    verifierAddress: addr(
      "LOCAL_VERIFIER_ADDRESS",
      "0x185dd895d5B947b7ab69F6Abe3b603C89Ab88F2B",
    ),
    blockTime: 2,
    finalityConfirmations: 12,
    tokens: localTokens(),
  },
  [ChainId.INK]: {
    chain: ink,
    easAddress: "0x4200000000000000000000000000000000000021",
    schemaRegistryAddress: "0x4200000000000000000000000000000000000020",
    schemaUID:
      "0x0000000000000000000000000000000000000000000000000000000000000000",
    resolverAddress: "0x0000000000000000000000000000000000000000",
    verifierAddress: "0x0000000000000000000000000000000000000000",
    blockTime: 2,
    finalityConfirmations: 12,
    tokens: {},
  },
};
