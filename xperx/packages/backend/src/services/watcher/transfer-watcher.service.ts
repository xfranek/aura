import { ChainId } from "../../config/chains";
import type { WatchableChainAdapter } from "../balance/adapters/chain-adapter.interface";
import type { InvalidationService } from "./invalidation.service";

/**
 * RPC-based transfer watcher — INK SEPOLIA ONLY.
 *
 * On INK mainnet, transfer events are ingested via the Subsquid (SQD) indexer,
 * which pushes events to POST /v1/internal/transfers. This service should NOT
 * be started for mainnet deployments.
 *
 * Set DISABLE_EMBEDDED_WATCHER=true when using the SQD pipe (INK mainnet)
 * or when running the watcher as a separate Docker service.
 */
export class TransferWatcherService {
  private unwatchers: (() => void)[] = [];

  constructor(
    private adapter: WatchableChainAdapter,
    private invalidationService: InvalidationService,
    private trackedTokens: `0x${string}`[]
  ) {}

  start() {
    if (this.adapter.chain !== ChainId.INK_SEPOLIA) {
      console.warn(
        `[WATCHER] Skipping RPC watcher — chain ${this.adapter.chain} uses Subsquid indexer, not RPC polling.`
      );
      return;
    }

    for (const tokenAddress of this.trackedTokens) {
      const unwatch = this.adapter.watchTransfers(
        tokenAddress,
        async (event) => {
          console.log(
            `[WATCHER] Transfer detected: ${event.from} → ${event.to} (${event.amount})`
          );
          try {
            await this.invalidationService.processTransfer(event);
          } catch (err) {
            console.error("[WATCHER] Error processing transfer:", err);
          }
        }
      );
      this.unwatchers.push(unwatch);
    }
    console.log(
      `[WATCHER] Watching ${this.trackedTokens.length} token contracts via viem:`
    );
    for (const addr of this.trackedTokens) {
      console.log(`  → ${addr}`);
    }
  }

  stop() {
    this.unwatchers.forEach((unwatch) => unwatch());
    this.unwatchers = [];
  }
}
