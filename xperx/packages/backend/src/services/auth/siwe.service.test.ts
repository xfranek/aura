import { describe, expect, test, beforeEach, mock } from "bun:test";
import { SiweService } from "./siwe.service";

function createMockRedis() {
  const store = new Map<string, string>();
  return {
    store,
    setex: mock(async (key: string, _ttl: number, value: string) => {
      store.set(key, value);
      return "OK";
    }),
    get: mock(async (key: string) => store.get(key) ?? null),
    del: mock(async (key: string) => {
      store.delete(key);
      return 1;
    }),
  };
}

function createMockDb() {
  return {
    query: {
      wallets: {
        findFirst: mock(async () => null),
      },
    },
    insert: mock(() => ({
      values: mock(() => ({
        returning: mock(async () => [{ id: "new_user_1" }]),
      })),
    })),
  };
}

describe("SiweService", () => {
  let redis: ReturnType<typeof createMockRedis>;
  let db: ReturnType<typeof createMockDb>;
  let service: SiweService;

  beforeEach(() => {
    redis = createMockRedis();
    db = createMockDb();
    service = new SiweService(redis as any, db as any);
  });

  describe("createNonce", () => {
    test("returns a hex string nonce", async () => {
      const nonce = await service.createNonce();
      expect(nonce).toMatch(/^[0-9a-f]{32}$/);
    });

    test("stores nonce in redis with TTL", async () => {
      const nonce = await service.createNonce();
      expect(redis.setex).toHaveBeenCalledTimes(1);
      expect(redis.setex.mock.calls[0][0]).toBe(`siwe:nonce:${nonce}`);
      expect(redis.setex.mock.calls[0][1]).toBe(300); // 5 min TTL
      expect(redis.setex.mock.calls[0][2]).toBe("1");
    });

    test("generates unique nonces", async () => {
      const n1 = await service.createNonce();
      const n2 = await service.createNonce();
      expect(n1).not.toBe(n2);
    });
  });

  describe("verifyAndAuthenticate", () => {
    test("throws on invalid SIWE message format", async () => {
      await expect(
        service.verifyAndAuthenticate("not a valid SIWE message", "0xsignature")
      ).rejects.toThrow();
    });

    test("throws on empty message", async () => {
      await expect(
        service.verifyAndAuthenticate("", "0xsig")
      ).rejects.toThrow();
    });
  });
});
