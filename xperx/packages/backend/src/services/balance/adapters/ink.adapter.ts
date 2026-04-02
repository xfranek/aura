import { createPublicClient, http, parseAbi } from "viem";
import type {
  WatchableChainAdapter,
  ChainId,
  TokenBalance,
  TransferEvent,
} from "./chain-adapter.interface";
import { CHAIN_CONFIG } from "../../../config/chains";

const erc20Abi = parseAbi([
  "function balanceOf(address account) view returns (uint256)",
  "function sharesOf(address account) view returns (uint256)",
  "function decimals() view returns (uint8)",
  "function symbol() view returns (string)",
  "event Transfer(address indexed from, address indexed to, uint256 value)",
]);

/**
 * INK chain adapter — balance reads for all INK chains, transfer watching
 * for INK Sepolia only.
 *
 * Transfer event ingestion:
 *   INK Sepolia  → watchTransfers() via viem RPC polling
 *   INK mainnet  → Subsquid (SQD) indexer → POST /v1/internal/transfers
 *
 * Both paths converge on invalidationService.processTransfer().
 */
export class InkAdapter implements WatchableChainAdapter {
  chain: ChainId;
  private client;

  constructor(chain: ChainId, rpcUrl: string) {
    this.chain = chain;
    this.client = createPublicClient({
      chain: CHAIN_CONFIG[chain]?.chain,
      transport: http(rpcUrl),
    });
  }

  async getBalance(
    walletAddress: `0x${string}`,
    tokenAddress: `0x${string}`
  ): Promise<TokenBalance> {
    const [rawBalance, decimals, blockNumber] = await Promise.all([
      this.readWalletBalance(walletAddress, tokenAddress),
      this.client.readContract({
        address: tokenAddress,
        abi: erc20Abi,
        functionName: "decimals",
      }),
      this.client.getBlockNumber(),
    ]);

    return {
      balance: rawBalance,
      decimals,
      normalizedBalance: Number(rawBalance) / 10 ** decimals,
      chain: this.chain,
      tokenAddress,
      walletAddress,
      blockNumber,
      timestamp: Date.now(),
    };
  }

  private async readWalletBalance(
    walletAddress: `0x${string}`,
    tokenAddress: `0x${string}`
  ): Promise<bigint> {
    try {
      return await this.client.readContract({
        address: tokenAddress,
        abi: erc20Abi,
        functionName: "sharesOf",
        args: [walletAddress],
      });
    } catch {
      return this.client.readContract({
        address: tokenAddress,
        abi: erc20Abi,
        functionName: "balanceOf",
        args: [walletAddress],
      });
    }
  }

  watchTransfers(
    tokenAddress: `0x${string}`,
    callback: (event: TransferEvent) => void
  ): () => void {
    const unwatch = this.client.watchContractEvent({
      address: tokenAddress,
      abi: erc20Abi,
      eventName: "Transfer",
      onLogs: (logs) => {
        for (const log of logs) {
          callback({
            chain: this.chain,
            tokenAddress,
            from: log.args.from!,
            to: log.args.to!,
            amount: log.args.value!,
            blockNumber: log.blockNumber,
            transactionHash: log.transactionHash,
            logIndex: log.logIndex,
            timestamp: Date.now(),
          });
        }
      },
    });

    return unwatch;
  }
}
