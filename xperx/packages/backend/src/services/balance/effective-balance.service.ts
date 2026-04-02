import {
  createPublicClient,
  http,
  parseAbi,
  type PublicClient,
} from "viem";
import { CHAIN_CONFIG } from "../../config/chains";

const erc20Abi = parseAbi([
  "function balanceOf(address account) view returns (uint256)",
  "function sharesOf(address account) view returns (uint256)",
]);

const vaultAbi = parseAbi([
  "function balanceOf(address account) view returns (uint256)",
  "function convertToAssets(uint256 shares) view returns (uint256)",
]);

export type EligibilitySource = "wallet" | "wallet_plus_vault";
export type BalanceMethod = "balanceOf" | "sharesOf";

export interface EffectiveBalanceInput {
  chain: number;
  walletAddress: `0x${string}`;
  tokenAddress: `0x${string}`;
  vaultAddress?: `0x${string}` | null;
  balanceMethod?: BalanceMethod | null;
}

export interface EffectiveBalancePosition {
  walletBalance: bigint;
  vaultBalance: bigint;
  effectiveBalance: bigint;
}

export class EffectiveBalanceService {
  private clients = new Map<number, PublicClient>();

  constructor(private rpcUrl: string) {}

  async readPosition(
    input: EffectiveBalanceInput
  ): Promise<EffectiveBalancePosition> {
    const walletBalance = await this.readWalletBalance(input);
    const vaultBalance = input.vaultAddress
      ? await this.readVaultBalance(
          input.chain,
          input.walletAddress,
          input.vaultAddress
        )
      : 0n;

    return {
      walletBalance,
      vaultBalance,
      effectiveBalance: walletBalance + vaultBalance,
    };
  }

  async readWalletBalance(input: EffectiveBalanceInput): Promise<bigint> {
    const client = this.getClient(input.chain);

    if (input.balanceMethod === "sharesOf") {
      try {
        return await client.readContract({
          address: input.tokenAddress,
          abi: erc20Abi,
          functionName: "sharesOf",
          args: [input.walletAddress],
        });
      } catch {
        return client.readContract({
          address: input.tokenAddress,
          abi: erc20Abi,
          functionName: "balanceOf",
          args: [input.walletAddress],
        });
      }
    }

    return client.readContract({
      address: input.tokenAddress,
      abi: erc20Abi,
      functionName: "balanceOf",
      args: [input.walletAddress],
    });
  }

  async readVaultBalance(
    chain: number,
    walletAddress: `0x${string}`,
    vaultAddress: `0x${string}`
  ): Promise<bigint> {
    const client = this.getClient(chain);
    const shares = await client.readContract({
      address: vaultAddress,
      abi: vaultAbi,
      functionName: "balanceOf",
      args: [walletAddress],
    });

    if (shares === 0n) return 0n;

    return client.readContract({
      address: vaultAddress,
      abi: vaultAbi,
      functionName: "convertToAssets",
      args: [shares],
    });
  }

  private getClient(chain: number): PublicClient {
    const existing = this.clients.get(chain);
    if (existing) return existing;

    const chainConfig = CHAIN_CONFIG[chain];
    if (!chainConfig) {
      throw new Error(`Unsupported chain for effective balance reads: ${chain}`);
    }

    const client = createPublicClient({
      chain: chainConfig.chain,
      transport: http(this.rpcUrl),
    });

    this.clients.set(chain, client);
    return client;
  }
}
