import { describe, expect, test, beforeEach, mock } from "bun:test";
import { PerksService } from "./perks.service";

// --- Mock data ---
const PERK_1 = {
  id: "perk_1",
  partnerId: "partner_1",
  tokenAddress: "0xtoken1",
  tokenSymbol: "xTSLA",
  chain: 763373,
  minBalance: 100n,
  minHoldDays: 7,
  onChainPerkId: 1,
  name: "Premium Access",
  description: "Get premium",
  benefitType: "discount",
  benefitValue: "10%",
  perkType: "continuous",
  isActive: true,
  createdAt: new Date(),
  updatedAt: new Date(),
  maxRedemptions: null,
  cooldownDays: 0,
};

const PERK_2 = {
  ...PERK_1,
  id: "perk_2",
  tokenSymbol: "xAPPL",
  chain: 57073,
  name: "VIP Access",
};

function createMockDb(perksData: any[] = [PERK_1, PERK_2]) {
  return {
    query: {
      perks: {
        findMany: mock(async () => perksData.filter((p) => p.isActive)),
      },
      walletTokenTracking: {
        findFirst: mock(async () => null),
      },
      claims: {
        findMany: mock(async () => []),
      },
    },
  };
}

function createMockBalanceService() {
  return {
    getBalance: mock(async () => ({
      balance: 200n,
      decimals: 18,
      normalizedBalance: 0.0002,
      chain: 763373,
      tokenAddress: "0xtoken1" as `0x${string}`,
      walletAddress: "0xwallet" as `0x${string}`,
      blockNumber: 100n,
      timestamp: Date.now(),
    })),
  };
}

describe("PerksService", () => {
  let service: PerksService;
  let db: ReturnType<typeof createMockDb>;
  let balanceService: ReturnType<typeof createMockBalanceService>;

  beforeEach(() => {
    db = createMockDb();
    balanceService = createMockBalanceService();
    service = new PerksService(db as any, balanceService as any);
  });

  describe("listPerks", () => {
    test("returns all active perks when no filters", async () => {
      const result = await service.listPerks();
      expect(result).toHaveLength(2);
    });

    test("filters by chain", async () => {
      const result = await service.listPerks({ chain: 763373 });
      expect(result).toHaveLength(1);
      expect(result[0].id).toBe("perk_1");
    });

    test("filters by tokenSymbol", async () => {
      const result = await service.listPerks({ tokenSymbol: "xAPPL" });
      expect(result).toHaveLength(1);
      expect(result[0].id).toBe("perk_2");
    });

    test("filters by both chain and tokenSymbol", async () => {
      const result = await service.listPerks({ chain: 763373, tokenSymbol: "xTSLA" });
      expect(result).toHaveLength(1);
      expect(result[0].id).toBe("perk_1");
    });

    test("returns empty when no perks match filters", async () => {
      const result = await service.listPerks({ chain: 999 });
      expect(result).toHaveLength(0);
    });
  });

  describe("getEligiblePerks", () => {
    test("returns eligible when balance meets minBalance", async () => {
      // Default mock balance is 200n, minBalance is 100n
      db = createMockDb([PERK_1]);
      service = new PerksService(db as any, balanceService as any);

      const result = await service.getEligiblePerks("0xwallet" as `0x${string}`, 763373);
      expect(result).toHaveLength(1);
      expect(result[0].eligible).toBe(true);
      expect(result[0].currentBalance).toBe("200");
    });

    test("returns not eligible when balance below minBalance", async () => {
      balanceService.getBalance.mockImplementation(async () => ({
        balance: 50n,
        decimals: 18,
        normalizedBalance: 0.00005,
        chain: 763373,
        tokenAddress: "0xtoken1" as `0x${string}`,
        walletAddress: "0xwallet" as `0x${string}`,
        blockNumber: 100n,
        timestamp: Date.now(),
      }));
      db = createMockDb([PERK_1]);
      service = new PerksService(db as any, balanceService as any);

      const result = await service.getEligiblePerks("0xwallet" as `0x${string}`, 763373);
      expect(result[0].eligible).toBe(false);
    });

    test("meetsHoldingPeriod is true when holding long enough", async () => {
      const tenDaysAgo = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
      db = createMockDb([PERK_1]);
      db.query.walletTokenTracking.findFirst.mockImplementation(async () => ({
        firstSeenAt: tenDaysAgo,
      }));
      service = new PerksService(db as any, balanceService as any);

      const result = await service.getEligiblePerks("0xwallet" as `0x${string}`, 763373);
      expect(result[0].meetsHoldingPeriod).toBe(true);
    });

    test("meetsHoldingPeriod is false when holding too short", async () => {
      const oneDayAgo = new Date(Date.now() - 1 * 24 * 60 * 60 * 1000);
      db = createMockDb([PERK_1]);
      db.query.walletTokenTracking.findFirst.mockImplementation(async () => ({
        firstSeenAt: oneDayAgo,
      }));
      service = new PerksService(db as any, balanceService as any);

      const result = await service.getEligiblePerks("0xwallet" as `0x${string}`, 763373);
      // minHoldDays is 7, holding only 1 day
      expect(result[0].meetsHoldingPeriod).toBe(false);
    });

    test("meetsHoldingPeriod is false when no tracking record", async () => {
      db = createMockDb([PERK_1]);
      service = new PerksService(db as any, balanceService as any);

      const result = await service.getEligiblePerks("0xwallet" as `0x${string}`, 763373);
      expect(result[0].meetsHoldingPeriod).toBe(false);
    });

    test("handles balance service errors gracefully", async () => {
      balanceService.getBalance.mockImplementation(async () => {
        throw new Error("RPC down");
      });
      db = createMockDb([PERK_1]);
      service = new PerksService(db as any, balanceService as any);

      const result = await service.getEligiblePerks("0xwallet" as `0x${string}`, 763373);
      expect(result[0].eligible).toBe(false);
      expect(result[0].meetsHoldingPeriod).toBe(false);
      expect(result[0].currentBalance).toBe("0");
    });

    test("normalizes wallet address to lowercase", async () => {
      db = createMockDb([PERK_1]);
      service = new PerksService(db as any, balanceService as any);

      await service.getEligiblePerks("0xABCDEF" as `0x${string}`, 763373);
      const calledWith = balanceService.getBalance.mock.calls[0][1];
      expect(calledWith).toBe("0xabcdef");
    });
  });

  describe("listClaims", () => {
    test("queries claims by userId", async () => {
      await service.listClaims("user_1");
      expect(db.query.claims.findMany).toHaveBeenCalledTimes(1);
    });

    test("queries with status filter when provided", async () => {
      await service.listClaims("user_1", "ACTIVE");
      expect(db.query.claims.findMany).toHaveBeenCalledTimes(1);
    });

    test("queries without status filter when not provided", async () => {
      await service.listClaims("user_1");
      expect(db.query.claims.findMany).toHaveBeenCalledTimes(1);
    });
  });
});
