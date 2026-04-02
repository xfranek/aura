import { describe, expect, test, beforeEach, mock } from "bun:test";
import { BalanceService } from "./balance.service";
import type { ChainAdapter, ChainId, TokenBalance } from "./adapters/chain-adapter.interface";

// --- Mock Redis ---
function createMockRedis() {
  const store = new Map<string, { value: string; ttl: number }>();
  return {
    store,
    get: mock(async (key: string) => store.get(key)?.value ?? null),
    setex: mock(async (key: string, ttl: number, value: string) => {
      store.set(key, { value, ttl });
      return "OK";
    }),
    del: mock(async (key: string) => {
      store.delete(key);
      return 1;
    }),
  };
}

// --- Mock Adapter ---
function createMockAdapter(chain: ChainId): ChainAdapter & { getBalance: ReturnType<typeof mock> } {
  return {
    chain,
    getBalance: mock(async (_wallet: `0x${string}`, _token: `0x${string}`): Promise<TokenBalance> => ({
      balance: 1000n,
      decimals: 18,
      normalizedBalance: 0.000000000000001,
      chain,
      tokenAddress: _token,
      walletAddress: _wallet,
      blockNumber: 100n,
      timestamp: Date.now(),
    })),
  };
}

const CHAIN = 763373 as ChainId;
const WALLET = "0xABcDef1234567890ABcDef1234567890ABcDef12" as `0x${string}`;
const TOKEN = "0x1111111111111111111111111111111111111111" as `0x${string}`;

describe("BalanceService", () => {
  let service: BalanceService;
  let redis: ReturnType<typeof createMockRedis>;
  let adapter: ReturnType<typeof createMockAdapter>;

  beforeEach(() => {
    redis = createMockRedis();
    service = new BalanceService(redis as any);
    adapter = createMockAdapter(CHAIN);
    service.registerAdapter(adapter);
  });

  describe("getBalance", () => {
    test("fetches from adapter when cache is empty", async () => {
      const result = await service.getBalance(CHAIN, WALLET, TOKEN);
      expect(result.balance).toBe(1000n);
      expect(adapter.getBalance).toHaveBeenCalledTimes(1);
    });

    test("caches the result in redis", async () => {
      await service.getBalance(CHAIN, WALLET, TOKEN);
      expect(redis.setex).toHaveBeenCalledTimes(1);
      const key = `balance:${CHAIN}:${TOKEN.toLowerCase()}:${WALLET.toLowerCase()}`;
      expect(redis.setex.mock.calls[0][0]).toBe(key);
    });

    test("returns cached result on second call", async () => {
      await service.getBalance(CHAIN, WALLET, TOKEN);
      const result2 = await service.getBalance(CHAIN, WALLET, TOKEN);
      // Adapter called only once, second call served from cache
      expect(adapter.getBalance).toHaveBeenCalledTimes(1);
      expect(result2.balance).toBe(1000n);
    });

    test("forceRefresh bypasses cache", async () => {
      await service.getBalance(CHAIN, WALLET, TOKEN);
      await service.getBalance(CHAIN, WALLET, TOKEN, { forceRefresh: true });
      expect(adapter.getBalance).toHaveBeenCalledTimes(2);
    });

    test("throws if no adapter registered for chain", async () => {
      await expect(
        service.getBalance(99999 as ChainId, WALLET, TOKEN)
      ).rejects.toThrow("No adapter for chain 99999");
    });

    test("normalizes addresses to lowercase in cache key", async () => {
      const upperWallet = "0xABCDEF1234567890ABCDEF1234567890ABCDEF12" as `0x${string}`;
      const upperToken = "0xAAAABBBBCCCCDDDDEEEE1111222233334444555566" as `0x${string}`;
      await service.getBalance(CHAIN, upperWallet, upperToken);
      const key = redis.setex.mock.calls[0][0];
      expect(key).toBe(`balance:${CHAIN}:${upperToken.toLowerCase()}:${upperWallet.toLowerCase()}`);
    });

    test("uses INACTIVE_CACHE_TTL by default", async () => {
      await service.getBalance(CHAIN, WALLET, TOKEN);
      const ttl = redis.setex.mock.calls[0][1];
      // Default INACTIVE_CACHE_TTL_SECONDS is 300
      expect(ttl).toBe(300);
    });

    test("uses ACTIVE_CACHE_TTL when hasActivePerk is true", async () => {
      await service.getBalance(CHAIN, WALLET, TOKEN, { hasActivePerk: true });
      const ttl = redis.setex.mock.calls[0][1];
      // Default ACTIVE_CACHE_TTL_SECONDS is 30
      expect(ttl).toBe(30);
    });
  });

  describe("invalidateCache", () => {
    test("deletes the cache key from redis", async () => {
      await service.getBalance(CHAIN, WALLET, TOKEN);
      await service.invalidateCache(CHAIN, WALLET, TOKEN);
      expect(redis.del).toHaveBeenCalledTimes(1);
      const key = `balance:${CHAIN}:${TOKEN.toLowerCase()}:${WALLET.toLowerCase()}`;
      expect(redis.del.mock.calls[0][0]).toBe(key);
    });

    test("after invalidation, next getBalance hits adapter", async () => {
      await service.getBalance(CHAIN, WALLET, TOKEN);
      await service.invalidateCache(CHAIN, WALLET, TOKEN);
      await service.getBalance(CHAIN, WALLET, TOKEN);
      expect(adapter.getBalance).toHaveBeenCalledTimes(2);
    });
  });

  describe("getAggregateBalance", () => {
    test("sums normalized balances across wallets", async () => {
      const wallet2 = "0x2222222222222222222222222222222222222222" as `0x${string}`;
      adapter.getBalance.mockImplementation(async (w: `0x${string}`, t: `0x${string}`) => ({
        balance: 500n,
        decimals: 18,
        normalizedBalance: 10.5,
        chain: CHAIN,
        tokenAddress: t,
        walletAddress: w,
        blockNumber: 100n,
        timestamp: Date.now(),
      }));

      const total = await service.getAggregateBalance(
        [
          { chain: CHAIN, address: WALLET },
          { chain: CHAIN, address: wallet2 },
        ],
        TOKEN
      );
      expect(total).toBe(21.0);
    });
  });
});
