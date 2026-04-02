import { describe, expect, test, beforeEach, mock } from "bun:test";
import { ClaimService } from "./claim.service";

const PERK = {
  id: "perk_1",
  partnerId: "partner_1",
  tokenAddress: "0xToken1",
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
  partner: { id: "partner_1", webhookUrl: "https://partner.com/webhook" },
};

const TRACKING = {
  walletAddress: "0xwallet",
  tokenAddress: "0xtoken1",
  chain: 763373,
  firstSeenAt: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000), // 30 days ago
  hasActiveClaim: false,
};

function createMockDb() {
  return {
    query: {
      perks: {
        findFirst: mock(async () => PERK),
      },
      walletTokenTracking: {
        findFirst: mock(async () => TRACKING),
      },
      claims: {
        findFirst: mock(async () => null), // no existing claim by default
      },
    },
    insert: mock(() => ({
      values: mock(() => ({
        returning: mock(async () => [
          {
            id: "claim_1",
            claimedAt: new Date(),
            status: "ACTIVE",
          },
        ]),
        onConflictDoUpdate: mock(() => ({
          // for walletTokenTracking upsert
        })),
      })),
    })),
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

function createMockEasService() {
  return {
    createAttestation: mock(async () => ({
      attestationUID: "0xatt123" as `0x${string}`,
      txHash: "0xtx123" as `0x${string}`,
    })),
  };
}

function createMockWebhookService() {
  return {
    dispatch: mock(async () => {}),
  };
}

describe("ClaimService", () => {
  let service: ClaimService;
  let db: ReturnType<typeof createMockDb>;
  let balanceService: ReturnType<typeof createMockBalanceService>;
  let easService: ReturnType<typeof createMockEasService>;
  let webhookService: ReturnType<typeof createMockWebhookService>;

  beforeEach(() => {
    db = createMockDb();
    balanceService = createMockBalanceService();
    easService = createMockEasService();
    webhookService = createMockWebhookService();
    service = new ClaimService(
      db as any,
      balanceService as any,
      easService as any,
      webhookService as any
    );
  });

  describe("claimPerk — happy path", () => {
    test("returns claimId, attestationUID, txHash on success", async () => {
      const result = await service.claimPerk({
        userId: "user_1",
        walletAddress: "0xWallet" as `0x${string}`,
        chain: 763373,
        perkId: "perk_1",
      });

      expect(result.claimId).toBe("claim_1");
      expect(result.attestationUID).toBe("0xatt123");
      expect(result.txHash).toBe("0xtx123");
    });

    test("creates attestation with correct params", async () => {
      await service.claimPerk({
        userId: "user_1",
        walletAddress: "0xWallet" as `0x${string}`,
        chain: 763373,
        perkId: "perk_1",
      });

      expect(easService.createAttestation).toHaveBeenCalledTimes(1);
      const args = easService.createAttestation.mock.calls[0][0];
      expect(args.token).toBe("0xToken1"); // perk's tokenAddress
      expect(args.minBalance).toBe(100n);
      expect(args.perkId).toBe(1);
      expect(args.wallet).toBe("0xwallet"); // lowercased
      expect(args.minHoldDays).toBe(7);
    });

    test("dispatches perk.activated webhook", async () => {
      await service.claimPerk({
        userId: "user_1",
        walletAddress: "0xWallet" as `0x${string}`,
        chain: 763373,
        perkId: "perk_1",
      });

      expect(webhookService.dispatch).toHaveBeenCalledTimes(1);
      const [partnerId, payload] = webhookService.dispatch.mock.calls[0];
      expect(partnerId).toBe("partner_1");
      expect(payload.type).toBe("perk.activated");
    });

    test("fetches balance with forceRefresh: true", async () => {
      await service.claimPerk({
        userId: "user_1",
        walletAddress: "0xWallet" as `0x${string}`,
        chain: 763373,
        perkId: "perk_1",
      });

      const opts = balanceService.getBalance.mock.calls[0][3];
      expect(opts).toEqual({ forceRefresh: true });
    });

    test("normalizes wallet address to lowercase", async () => {
      await service.claimPerk({
        userId: "user_1",
        walletAddress: "0xABCDEF" as `0x${string}`,
        chain: 763373,
        perkId: "perk_1",
      });

      const walletArg = balanceService.getBalance.mock.calls[0][1];
      expect(walletArg).toBe("0xabcdef");
    });
  });

  describe("claimPerk — validation errors", () => {
    test("throws PERK_NOT_FOUND when perk doesn't exist", async () => {
      db.query.perks.findFirst.mockImplementation(async () => null);

      await expect(
        service.claimPerk({
          userId: "user_1",
          walletAddress: "0xwallet" as `0x${string}`,
          chain: 763373,
          perkId: "nonexistent",
        })
      ).rejects.toThrow("Perk not found");
    });

    test("throws INSUFFICIENT_BALANCE when balance too low", async () => {
      balanceService.getBalance.mockImplementation(async () => ({
        balance: 50n, // below minBalance of 100n
        decimals: 18,
        normalizedBalance: 0.00005,
        chain: 763373,
        tokenAddress: "0xtoken1" as `0x${string}`,
        walletAddress: "0xwallet" as `0x${string}`,
        blockNumber: 100n,
        timestamp: Date.now(),
      }));

      await expect(
        service.claimPerk({
          userId: "user_1",
          walletAddress: "0xwallet" as `0x${string}`,
          chain: 763373,
          perkId: "perk_1",
        })
      ).rejects.toThrow("Insufficient balance");
    });

    test("throws HOLDING_PERIOD_NOT_MET when no tracking record", async () => {
      db.query.walletTokenTracking.findFirst.mockImplementation(async () => null);

      await expect(
        service.claimPerk({
          userId: "user_1",
          walletAddress: "0xwallet" as `0x${string}`,
          chain: 763373,
          perkId: "perk_1",
        })
      ).rejects.toThrow("No holding history found");
    });

    test("throws HOLDING_PERIOD_NOT_MET when holding too short", async () => {
      db.query.walletTokenTracking.findFirst.mockImplementation(async () => ({
        ...TRACKING,
        firstSeenAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000), // 2 days
      }));

      await expect(
        service.claimPerk({
          userId: "user_1",
          walletAddress: "0xwallet" as `0x${string}`,
          chain: 763373,
          perkId: "perk_1",
        })
      ).rejects.toThrow("Minimum holding period not met");
    });

    test("throws DUPLICATE_ACTIVE_CLAIM when active claim exists", async () => {
      db.query.claims.findFirst.mockImplementation(async () => ({
        id: "existing_claim",
        status: "ACTIVE",
      }));

      await expect(
        service.claimPerk({
          userId: "user_1",
          walletAddress: "0xwallet" as `0x${string}`,
          chain: 763373,
          perkId: "perk_1",
        })
      ).rejects.toThrow("You already have an active claim");
    });

    test("throws ATTESTATION_FAILED when EAS fails", async () => {
      easService.createAttestation.mockImplementation(async () => {
        throw new Error("chain congested");
      });

      await expect(
        service.claimPerk({
          userId: "user_1",
          walletAddress: "0xwallet" as `0x${string}`,
          chain: 763373,
          perkId: "perk_1",
        })
      ).rejects.toThrow("Failed to create attestation: chain congested");
    });
  });

  describe("claimPerk — order of operations", () => {
    test("does not create attestation if balance check fails", async () => {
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

      try {
        await service.claimPerk({
          userId: "user_1",
          walletAddress: "0xwallet" as `0x${string}`,
          chain: 763373,
          perkId: "perk_1",
        });
      } catch {}

      expect(easService.createAttestation).not.toHaveBeenCalled();
    });

    test("does not dispatch webhook if attestation fails", async () => {
      easService.createAttestation.mockImplementation(async () => {
        throw new Error("EAS down");
      });

      try {
        await service.claimPerk({
          userId: "user_1",
          walletAddress: "0xwallet" as `0x${string}`,
          chain: 763373,
          perkId: "perk_1",
        });
      } catch {}

      expect(webhookService.dispatch).not.toHaveBeenCalled();
    });

    test("does not insert claim if attestation fails", async () => {
      easService.createAttestation.mockImplementation(async () => {
        throw new Error("EAS down");
      });

      try {
        await service.claimPerk({
          userId: "user_1",
          walletAddress: "0xwallet" as `0x${string}`,
          chain: 763373,
          perkId: "perk_1",
        });
      } catch {}

      expect(db.insert).not.toHaveBeenCalled();
    });
  });
});
