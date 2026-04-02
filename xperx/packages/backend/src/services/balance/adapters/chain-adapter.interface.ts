import { ChainId } from "../../../config/chains";

export { ChainId };

export interface TokenBalance {
  balance: bigint;
  decimals: number;
  normalizedBalance: number;
  chain: ChainId;
  tokenAddress: `0x${string}`;
  walletAddress: `0x${string}`;
  blockNumber: bigint;
  timestamp: number;
}

export interface ChainAdapter {
  chain: ChainId;

  getBalance(
    walletAddress: `0x${string}`,
    tokenAddress: `0x${string}`
  ): Promise<TokenBalance>;
}

/**
 * Extended adapter for chains where the backend watches Transfer events
 * via RPC polling. Currently only used for INK Sepolia.
 *
 * INK mainnet uses the Subsquid (SQD) indexer instead — transfer events
 * arrive via POST /v1/internal/transfers and do not go through this interface.
 */
export interface WatchableChainAdapter extends ChainAdapter {
  watchTransfers(
    tokenAddress: `0x${string}`,
    callback: (event: TransferEvent) => void
  ): () => void;
}

export interface TransferEvent {
  chain: ChainId;
  tokenAddress: `0x${string}`;
  from: `0x${string}`;
  to: `0x${string}`;
  amount: bigint;
  blockNumber: bigint;
  transactionHash: `0x${string}`;
  logIndex: number;
  timestamp: number;
}
