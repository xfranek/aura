import Redis from "ioredis";

export interface CacheStore {
  get(key: string): Promise<string | null>;
  setex(key: string, seconds: number, value: string): Promise<void>;
  del(key: string): Promise<void>;
  disconnect(): void;
}

export function createCacheStore(redisUrl: string): CacheStore {
  if (redisUrl.startsWith("memory://")) {
    const store = new Map<string, { value: string; expiresAt: number }>();

    return {
      get: async (key) => {
        const entry = store.get(key);
        if (!entry) return null;
        if (Date.now() >= entry.expiresAt) {
          store.delete(key);
          return null;
        }
        return entry.value;
      },
      setex: async (key, seconds, value) => {
        store.set(key, {
          value,
          expiresAt: Date.now() + seconds * 1000,
        });
      },
      del: async (key) => {
        store.delete(key);
      },
      disconnect: () => {
        store.clear();
      },
    };
  }

  const client = new Redis(redisUrl);

  return {
    get: (key) => client.get(key),
    setex: async (key, seconds, value) => {
      await client.setex(key, seconds, value);
    },
    del: async (key) => {
      await client.del(key);
    },
    disconnect: () => {
      client.disconnect();
    },
  };
}
