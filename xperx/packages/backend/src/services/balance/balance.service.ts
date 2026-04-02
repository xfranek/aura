import type {
  ChainAdapter,
  ChainId,
  TokenBalance,
} from "./adapters/chain-adapter.interface";
import { env } from "../../config/env";
import type { CacheStore } from "../cache/store";

export class BalanceService {
  private adapters: Map<ChainId, ChainAdapter> = new Map();
  private redis: CacheStore;

  constructor(redis: CacheStore) {
    this.redis = redis;
  }

  registerAdapter(adapter: ChainAdapter) {
    this.adapters.set(adapter.chain, adapter);
  }

  async getBalance(
    chain: ChainId,
    walletAddress: `0x${string}`,
    tokenAddress: `0x${string}`,
    options?: { forceRefresh?: boolean; hasActivePerk?: boolean }
  ): Promise<TokenBalance> {
    const cacheKey = `balance:${chain}:${tokenAddress.toLowerCase()}:${walletAddress.toLowerCase()}`;

    if (!options?.forceRefresh) {
      const cached = await this.redis.get(cacheKey);
      if (cached) {
        const parsed = JSON.parse(cached);
        parsed.balance = BigInt(parsed.balance);
        parsed.blockNumber = BigInt(parsed.blockNumber);
        return parsed;
      }
    }

    const adapter = this.adapters.get(chain);
    if (!adapter) throw new Error(`No adapter for chain ${chain}`);

    const balance = await adapter.getBalance(walletAddress, tokenAddress);

    const ttl = options?.hasActivePerk
      ? env.ACTIVE_CACHE_TTL_SECONDS
      : env.INACTIVE_CACHE_TTL_SECONDS;
    const serializable = {
      ...balance,
      balance: balance.balance.toString(),
      blockNumber: balance.blockNumber.toString(),
    };
    await this.redis.setex(cacheKey, ttl, JSON.stringify(serializable));

    return balance;
  }

  async invalidateCache(
    chain: ChainId,
    walletAddress: `0x${string}`,
    tokenAddress: `0x${string}`
  ) {
    const cacheKey = `balance:${chain}:${tokenAddress.toLowerCase()}:${walletAddress.toLowerCase()}`;
    await this.redis.del(cacheKey);
  }

  async getAggregateBalance(
    walletAddresses: { chain: ChainId; address: `0x${string}` }[],
    tokenAddress: `0x${string}`
  ): Promise<number> {
    const balances = await Promise.all(
      walletAddresses.map((w) =>
        this.getBalance(w.chain, w.address, tokenAddress)
      )
    );
    return balances.reduce((sum, b) => sum + b.normalizedBalance, 0);
  }
}
