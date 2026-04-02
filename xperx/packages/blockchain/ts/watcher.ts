import { ethers } from "ethers";

const ERC20_TRANSFER_TOPIC = ethers.id("Transfer(address,address,uint256)");

export interface TransferEvent {
  token: string;
  from: string;
  to: string;
  amount: bigint;
  blockNumber: number;
  txHash: string;
  timestamp: number;
  detectedAt: number;
}

export interface WatcherConfig {
  rpcUrl: string;
  tokenAddresses: string[];
  pollIntervalMs?: number;
  onTransfer: (event: TransferEvent) => Promise<void> | void;
  onError?: (error: Error) => void;
}

/**
 * ERC-20 TRANSFER WATCHER — INK SEPOLIA ONLY
 *
 * Standalone ethers.js RPC poller for testnet use. Polls blocks and filters
 * Transfer events directly against the INK Sepolia RPC endpoint.
 *
 * NOT used by the backend in production. The backend has its own viem-based
 * watcher (InkAdapter.watchTransfers) for Sepolia, and Subsquid (SQD) indexer
 * for INK mainnet.
 *
 * Used by: test-watcher.ts, onchain-demo.ts, full-demo.ts
 */
export class TransferWatcher {
  private provider: ethers.JsonRpcProvider;
  private tokens: string[];
  private pollInterval: number;
  private onTransfer: WatcherConfig["onTransfer"];
  private onError: WatcherConfig["onError"];
  private lastBlock: number = 0;
  private running: boolean = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private stats = { blocksProcessed: 0, transfersDetected: 0, startedAt: 0 };

  constructor(config: WatcherConfig) {
    this.provider = new ethers.JsonRpcProvider(config.rpcUrl);
    this.tokens = config.tokenAddresses.map((a) => a.toLowerCase());
    this.pollInterval = config.pollIntervalMs ?? 1000;
    this.onTransfer = config.onTransfer;
    this.onError = config.onError ?? ((e) => console.error("[watcher]", e.message));
  }

  async start(fromBlock?: number) {
    this.running = true;
    this.stats.startedAt = Date.now();

    if (fromBlock !== undefined) {
      this.lastBlock = fromBlock - 1;
    } else {
      this.lastBlock = await this.provider.getBlockNumber();
      console.log(`[watcher] Starting from block ${this.lastBlock + 1}`);
    }

    console.log(`[watcher] Watching ${this.tokens.length} token(s), polling every ${this.pollInterval}ms`);
    this.poll();
  }

  stop() {
    this.running = false;
    if (this.timer) clearTimeout(this.timer);
    console.log(
      `[watcher] Stopped. Blocks: ${this.stats.blocksProcessed}, Transfers: ${this.stats.transfersDetected}`
    );
  }

  private async poll() {
    if (!this.running) return;

    try {
      const currentBlock = await this.provider.getBlockNumber();

      if (currentBlock > this.lastBlock) {
        const fromBlock = this.lastBlock + 1;
        const toBlock = currentBlock;

        // Query Transfer logs for tracked tokens in the new block range
        const logs = await this.provider.getLogs({
          fromBlock,
          toBlock,
          topics: [ERC20_TRANSFER_TOPIC],
          address: this.tokens.length === 1 ? this.tokens[0] : undefined,
        });

        const detectedAt = Date.now();

        for (const log of logs) {
          // Filter by token address if multiple
          if (!this.tokens.includes(log.address.toLowerCase())) continue;

          const from = ethers.getAddress("0x" + log.topics[1].slice(26));
          const to = ethers.getAddress("0x" + log.topics[2].slice(26));
          const amount = BigInt(log.data);

          await this.onTransfer({
            token: log.address,
            from,
            to,
            amount,
            blockNumber: log.blockNumber,
            txHash: log.transactionHash,
            timestamp: Date.now(),
            detectedAt,
          });

          this.stats.transfersDetected++;
        }

        this.stats.blocksProcessed += toBlock - fromBlock + 1;
        this.lastBlock = toBlock;
      }
    } catch (err) {
      this.onError?.(err as Error);
    }

    // Schedule next poll
    if (this.running) {
      this.timer = setTimeout(() => this.poll(), this.pollInterval);
    }
  }
}
