import { describe, expect, test, beforeEach, mock } from "bun:test";
import { InvalidationService } from "./invalidation.service";
import type { TransferEvent } from "../balance/adapters/chain-adapter.interface";
import { ChainId } from "../../config/chains";

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000" as `0x${string}`;

function makeTransferEvent(overrides: Partial<TransferEvent> = {}): TransferEvent {
  return {
    chain: ChainId.INK_SEPOLIA,
    tokenAddress: "0xToken1" as `0x${string}`,
    from: "0xSender" as `0x${string}`,
    to: "0xReceiver" as `0x${string}`,
    amount: 1000n,
    blockNumber: 100n,
    transactionHash: "0xtxhash" as `0x${string}`,
    logIndex: 0,
    timestamp: Date.now(),
    ...overrides,
  };
}

const ACTIVE_CLAIM = {
  id: "claim_1",
  userId: "user_1",
  perkId: "perk_1",
  walletAddress: "0xsender",
  tokenAddress: "0xtoken1",
  chain: ChainId.INK_SEPOLIA,
  attestationUid: "0xatt1",
  txHash: "0xtx1",
  status: "ACTIVE",
  balanceAtClaim: 2000n,
  balanceAtRevocation: null,
  claimedAt: new Date(),
  revokedAt: null,
  previousClaimId: null,
  perk: {
    id: "perk_1",
    partnerId: "partner_1",
    name: "Premium",
    description: "Premium access",
    benefitType: "discount",
    benefitValue: "10%",
    tokenSymbol: "xTSLA",
    tokenAddress: "0xtoken1",
    chain: ChainId.INK_SEPOLIA,
    minBalance: 500n,
    minHoldDays: 7,
    onChainPerkId: 1,
    perkType: "continuous",
    eligibilitySource: "wallet",
    vaultAddress: null,
    balanceMethod: "balanceOf",
    partner: { id: "partner_1" },
  },
};

function createMockDb() {
  return {
    query: {
      claims: {
        findMany: mock(async () => []),
        findFirst: mock(async () => null),
      },
      perks: {
        findMany: mock(async () => []),
      },
      walletTokenTracking: {
        findFirst: mock(async () => null),
      },
    },
    insert: mock(() => ({
      values: mock(() => ({
        onConflictDoUpdate: mock(async () => {}),
        returning: mock(async () => [
          { id: "new_claim_1", claimedAt: new Date() },
        ]),
      })),
    })),
    update: mock(() => ({
      set: mock(() => ({
        where: mock(async () => {}),
      })),
    })),
  };
}

function createMockEffectiveBalanceService(balance = 1000n, vaultBalance = 0n) {
  return {
    readPosition: mock(async () => ({
      walletBalance: balance,
      vaultBalance,
      effectiveBalance: balance + vaultBalance,
    })),
  };
}

function createMockBalanceService(balance = 1000n) {
  return {
    invalidateCache: mock(async () => {}),
    getBalance: mock(async () => ({
      balance,
      decimals: 18,
      normalizedBalance: Number(balance) / 1e18,
      chain: ChainId.INK_SEPOLIA,
      tokenAddress: "0xtoken1" as `0x${string}`,
      walletAddress: "0xsender" as `0x${string}`,
      blockNumber: 100n,
      timestamp: Date.now(),
    })),
  };
}

function createMockEasService() {
  return {
    revokeAttestation: mock(async () => "0xrevoke_tx" as `0x${string}`),
    createAttestation: mock(async () => ({
      attestationUID: "0xnew_att" as `0x${string}`,
      txHash: "0xnew_tx" as `0x${string}`,
    })),
  };
}

function createMockWebhookService() {
  return {
    dispatch: mock(async () => {}),
  };
}

describe("InvalidationService", () => {
  let service: InvalidationService;
  let db: ReturnType<typeof createMockDb>;
  let balanceService: ReturnType<typeof createMockBalanceService>;
  let effectiveBalanceService: ReturnType<typeof createMockEffectiveBalanceService>;
  let easService: ReturnType<typeof createMockEasService>;
  let webhookService: ReturnType<typeof createMockWebhookService>;

  beforeEach(() => {
    db = createMockDb();
    balanceService = createMockBalanceService();
    effectiveBalanceService = createMockEffectiveBalanceService();
    easService = createMockEasService();
    webhookService = createMockWebhookService();
    service = new InvalidationService(
      db as any,
      balanceService as any,
      effectiveBalanceService as any,
      easService as any,
      webhookService as any
    );
  });

  describe("processTransfer", () => {
    test("normalizes addresses to lowercase", async () => {
      const event = makeTransferEvent({
        from: "0xABCDEF" as `0x${string}`,
        to: "0x123ABC" as `0x${string}`,
        tokenAddress: "0xTOKEN" as `0x${string}`,
      });

      await service.processTransfer(event);

      // invalidateCache should be called with lowercase addresses
      expect(balanceService.invalidateCache.mock.calls[0][1]).toBe("0xabcdef");
      expect(balanceService.invalidateCache.mock.calls[0][2]).toBe("0xtoken");
      expect(balanceService.invalidateCache.mock.calls[1][1]).toBe("0x123abc");
    });

    test("invalidates cache for both sender and receiver", async () => {
      await service.processTransfer(makeTransferEvent());

      expect(balanceService.invalidateCache).toHaveBeenCalledTimes(2);
    });
  });

  describe("checkForInvalidation (via processTransfer)", () => {
    test("skips if sender is zero address (mint)", async () => {
      const event = makeTransferEvent({ from: ZERO_ADDRESS });

      await service.processTransfer(event);

      // Should still invalidate caches
      expect(balanceService.invalidateCache).toHaveBeenCalledTimes(2);
      // But should NOT query for active claims (because from is 0x0)
      // Claims findMany is called for checkForInvalidation (skipped) and checkForReactivation
      // For reactivation, it queries revoked claims for the receiver
      expect(db.query.claims.findMany).toHaveBeenCalled();
    });

    test("does nothing when no active claims for sender", async () => {
      db.query.claims.findMany.mockImplementation(async () => []);

      await service.processTransfer(makeTransferEvent());

      expect(easService.revokeAttestation).not.toHaveBeenCalled();
    });

    test("revokes attestation when balance drops below threshold", async () => {
      // Balance drops to 100, but minBalance is 500
      balanceService = createMockBalanceService(100n);
      service = new InvalidationService(
        db as any,
        balanceService as any,
        effectiveBalanceService as any,
        easService as any,
        webhookService as any
      );

      // First findMany returns active claims (checkForInvalidation)
      // Second findMany returns no revoked claims (checkForReactivation)
      let callCount = 0;
      db.query.claims.findMany.mockImplementation(async () => {
        callCount++;
        if (callCount === 1) return [ACTIVE_CLAIM];
        return [];
      });

      await service.processTransfer(makeTransferEvent());

      expect(easService.revokeAttestation).toHaveBeenCalledWith("0xatt1");
    });

    test("updates claim status to REVOKED", async () => {
      balanceService = createMockBalanceService(100n);
      service = new InvalidationService(
        db as any,
        balanceService as any,
        effectiveBalanceService as any,
        easService as any,
        webhookService as any
      );

      let callCount = 0;
      db.query.claims.findMany.mockImplementation(async () => {
        callCount++;
        if (callCount === 1) return [ACTIVE_CLAIM];
        return [];
      });

      await service.processTransfer(makeTransferEvent());

      // Check that update was called with REVOKED status
      expect(db.update).toHaveBeenCalled();
      const setCall = db.update.mock.results[0].value.set.mock.calls[0][0];
      expect(setCall.status).toBe("REVOKED");
      expect(setCall.revokedReason).toBe("balance_below_threshold");
    });

    test("dispatches perk.revoked webhook on invalidation", async () => {
      balanceService = createMockBalanceService(100n);
      service = new InvalidationService(
        db as any,
        balanceService as any,
        effectiveBalanceService as any,
        easService as any,
        webhookService as any
      );

      let callCount = 0;
      db.query.claims.findMany.mockImplementation(async () => {
        callCount++;
        if (callCount === 1) return [ACTIVE_CLAIM];
        return [];
      });

      await service.processTransfer(makeTransferEvent());

      expect(webhookService.dispatch).toHaveBeenCalled();
      const [partnerId, payload] = webhookService.dispatch.mock.calls[0];
      expect(partnerId).toBe("partner_1");
      expect(payload.type).toBe("perk.revoked");
    });

    test("does NOT revoke when balance still above threshold", async () => {
      balanceService = createMockBalanceService(1000n);
      service = new InvalidationService(
        db as any,
        balanceService as any,
        effectiveBalanceService as any,
        easService as any,
        webhookService as any
      );

      let callCount = 0;
      db.query.claims.findMany.mockImplementation(async () => {
        callCount++;
        if (callCount === 1) return [ACTIVE_CLAIM];
        return [];
      });

      await service.processTransfer(makeTransferEvent());

      expect(easService.revokeAttestation).not.toHaveBeenCalled();
    });

    test("skips revocation for transactional perks", async () => {
      balanceService = createMockBalanceService(100n); // below threshold
      service = new InvalidationService(
        db as any,
        balanceService as any,
        effectiveBalanceService as any,
        easService as any,
        webhookService as any
      );

      const transactionalClaim = {
        ...ACTIVE_CLAIM,
        perk: { ...ACTIVE_CLAIM.perk, perkType: "transactional" },
      };

      let callCount = 0;
      db.query.claims.findMany.mockImplementation(async () => {
        callCount++;
        if (callCount === 1) return [transactionalClaim];
        return [];
      });

      await service.processTransfer(makeTransferEvent());

      expect(easService.revokeAttestation).not.toHaveBeenCalled();
    });

    test("continues processing other claims if EAS revocation fails", async () => {
      balanceService = createMockBalanceService(100n);
      easService.revokeAttestation.mockImplementation(async () => {
        throw new Error("EAS down");
      });
      service = new InvalidationService(
        db as any,
        balanceService as any,
        effectiveBalanceService as any,
        easService as any,
        webhookService as any
      );

      let callCount = 0;
      db.query.claims.findMany.mockImplementation(async () => {
        callCount++;
        if (callCount === 1) return [ACTIVE_CLAIM];
        return [];
      });

      // Should not throw — error is caught internally
      await service.processTransfer(makeTransferEvent());

      // Claim should still be updated to REVOKED even if attestation revocation fails
      expect(db.update).toHaveBeenCalled();
    });
  });

  describe("checkForReactivation (via processTransfer)", () => {
    test("skips if receiver is zero address (burn)", async () => {
      const event = makeTransferEvent({ to: ZERO_ADDRESS });

      await service.processTransfer(event);

      // For the zero-address receiver, we should NOT attempt reactivation
      // Only invalidation checks run for the sender
    });

    test("creates new tracking record for new wallet", async () => {
      db.query.walletTokenTracking.findFirst.mockImplementation(async () => null);

      await service.processTransfer(makeTransferEvent());

      expect(db.insert).toHaveBeenCalled();
    });

    test("resets firstSeenAt when previous balance was 0 (re-buy)", async () => {
      db.query.walletTokenTracking.findFirst.mockImplementation(async () => ({
        id: "tracking_1",
        walletAddress: "0xreceiver",
        tokenAddress: "0xtoken1",
        chain: ChainId.INK_SEPOLIA,
        firstSeenAt: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000),
        lastBalanceCheck: 0n, // was zero — sold everything
        hasActiveClaim: false,
      }));

      await service.processTransfer(makeTransferEvent());

      expect(db.update).toHaveBeenCalled();
      // Check that firstSeenAt is being reset (set to a new Date)
      const setArgs = db.update.mock.results[0].value.set.mock.calls[0][0];
      expect(setArgs.firstSeenAt).toBeInstanceOf(Date);
    });

    test("does NOT reset firstSeenAt when wallet already had balance", async () => {
      db.query.walletTokenTracking.findFirst.mockImplementation(async () => ({
        id: "tracking_1",
        walletAddress: "0xreceiver",
        tokenAddress: "0xtoken1",
        chain: ChainId.INK_SEPOLIA,
        firstSeenAt: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000),
        lastBalanceCheck: 500n, // already holding
        hasActiveClaim: false,
      }));

      await service.processTransfer(makeTransferEvent());

      expect(db.update).toHaveBeenCalled();
      const setArgs = db.update.mock.results[0].value.set.mock.calls[0][0];
      // Should only update lastBalanceCheck, NOT firstSeenAt
      expect(setArgs.firstSeenAt).toBeUndefined();
      expect(setArgs.lastBalanceCheck).toBeDefined();
    });

    test("reactivates revoked claim when balance restored and holding period met", async () => {
      // Setup: revoked claim with balance restored
      const revokedClaim = {
        ...ACTIVE_CLAIM,
        id: "revoked_claim_1",
        status: "REVOKED",
        revokedReason: "balance_below_threshold",
        balanceAtRevocation: 50n,
        reactivationEligibleAt: null,
      };

      let claimCallCount = 0;
      db.query.claims.findMany.mockImplementation(async () => {
        claimCallCount++;
        if (claimCallCount === 1) return []; // no active claims (invalidation)
        return [revokedClaim]; // revoked claims (reactivation)
      });

      // Tracking shows holding for 30 days
      db.query.walletTokenTracking.findFirst.mockImplementation(async () => ({
        id: "tracking_1",
        walletAddress: "0xreceiver",
        tokenAddress: "0xtoken1",
        chain: ChainId.INK_SEPOLIA,
        firstSeenAt: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000),
        lastBalanceCheck: 500n,
        hasActiveClaim: false,
      }));

      await service.processTransfer(makeTransferEvent());

      // Should create new attestation
      expect(easService.createAttestation).toHaveBeenCalled();
      // Should dispatch perk.reactivated webhook
      expect(webhookService.dispatch).toHaveBeenCalled();
      const [_, payload] = webhookService.dispatch.mock.calls[0];
      expect(payload.type).toBe("perk.reactivated");
    });

    test("sets PENDING_REACTIVATION when holding period not met", async () => {
      const revokedClaim = {
        ...ACTIVE_CLAIM,
        id: "revoked_claim_1",
        status: "REVOKED",
        revokedReason: "balance_below_threshold",
        balanceAtRevocation: 50n,
        reactivationEligibleAt: null,
      };

      let claimCallCount = 0;
      db.query.claims.findMany.mockImplementation(async () => {
        claimCallCount++;
        if (claimCallCount === 1) return [];
        return [revokedClaim];
      });

      // Tracking: firstSeenAt just 1 day ago (but minHoldDays = 7)
      db.query.walletTokenTracking.findFirst.mockImplementation(async () => ({
        id: "tracking_1",
        walletAddress: "0xreceiver",
        tokenAddress: "0xtoken1",
        chain: ChainId.INK_SEPOLIA,
        firstSeenAt: new Date(Date.now() - 1 * 24 * 60 * 60 * 1000),
        lastBalanceCheck: 500n,
        hasActiveClaim: false,
      }));

      await service.processTransfer(makeTransferEvent());

      // Should NOT create attestation
      expect(easService.createAttestation).not.toHaveBeenCalled();
      // Should set PENDING_REACTIVATION
      expect(db.update).toHaveBeenCalled();
    });

    test("does NOT save fake attestation when createAttestation fails", async () => {
      easService.createAttestation.mockImplementation(async () => {
        throw new Error("EAS contract call reverted");
      });
      service = new InvalidationService(
        db as any,
        balanceService as any,
        effectiveBalanceService as any,
        easService as any,
        webhookService as any
      );

      const revokedClaim = {
        ...ACTIVE_CLAIM,
        id: "revoked_claim_1",
        status: "REVOKED",
        revokedReason: "balance_below_threshold",
        balanceAtRevocation: 50n,
        reactivationEligibleAt: null,
      };

      let claimCallCount = 0;
      db.query.claims.findMany.mockImplementation(async () => {
        claimCallCount++;
        if (claimCallCount === 1) return [];
        return [revokedClaim];
      });

      db.query.walletTokenTracking.findFirst.mockImplementation(async () => ({
        id: "tracking_1",
        walletAddress: "0xreceiver",
        tokenAddress: "0xtoken1",
        chain: ChainId.INK_SEPOLIA,
        firstSeenAt: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000),
        lastBalanceCheck: 500n,
        hasActiveClaim: false,
      }));

      await service.processTransfer(makeTransferEvent());

      // Should NOT dispatch webhook with fake attestation data
      expect(webhookService.dispatch).not.toHaveBeenCalled();
    });

    test("does NOT mark old claim as SUPERSEDED when attestation fails", async () => {
      easService.createAttestation.mockImplementation(async () => {
        throw new Error("RPC timeout");
      });
      service = new InvalidationService(
        db as any,
        balanceService as any,
        effectiveBalanceService as any,
        easService as any,
        webhookService as any
      );

      const revokedClaim = {
        ...ACTIVE_CLAIM,
        id: "revoked_claim_1",
        status: "REVOKED",
        revokedReason: "balance_below_threshold",
        balanceAtRevocation: 50n,
        reactivationEligibleAt: null,
      };

      let claimCallCount = 0;
      db.query.claims.findMany.mockImplementation(async () => {
        claimCallCount++;
        if (claimCallCount === 1) return [];
        return [revokedClaim];
      });

      db.query.walletTokenTracking.findFirst.mockImplementation(async () => ({
        id: "tracking_1",
        walletAddress: "0xreceiver",
        tokenAddress: "0xtoken1",
        chain: ChainId.INK_SEPOLIA,
        firstSeenAt: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000),
        lastBalanceCheck: 500n,
        hasActiveClaim: false,
      }));

      await service.processTransfer(makeTransferEvent());

      // The old claim should remain REVOKED, not be set to SUPERSEDED
      const updateCalls = db.update.mock.results;
      for (const result of updateCalls) {
        const setCalls = result.value.set.mock.calls;
        for (const [setArg] of setCalls) {
          expect(setArg.status).not.toBe("SUPERSEDED");
        }
      }
    });

    test("claim stays REVOKED and can retry on next transfer", async () => {
      // First transfer: attestation fails
      easService.createAttestation.mockImplementationOnce(async () => {
        throw new Error("EAS down");
      });

      const revokedClaim = {
        ...ACTIVE_CLAIM,
        id: "revoked_claim_1",
        status: "REVOKED",
        revokedReason: "balance_below_threshold",
        balanceAtRevocation: 50n,
        reactivationEligibleAt: null,
      };

      let claimCallCount = 0;
      db.query.claims.findMany.mockImplementation(async () => {
        claimCallCount++;
        if (claimCallCount === 1) return [];
        return [revokedClaim];
      });

      db.query.walletTokenTracking.findFirst.mockImplementation(async () => ({
        id: "tracking_1",
        walletAddress: "0xreceiver",
        tokenAddress: "0xtoken1",
        chain: ChainId.INK_SEPOLIA,
        firstSeenAt: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000),
        lastBalanceCheck: 500n,
        hasActiveClaim: false,
      }));

      await service.processTransfer(makeTransferEvent());
      expect(easService.createAttestation).toHaveBeenCalledTimes(1);
      expect(webhookService.dispatch).not.toHaveBeenCalled();

      // Second transfer: attestation succeeds
      easService.createAttestation.mockImplementation(async () => ({
        attestationUID: "0xreal_att" as `0x${string}`,
        txHash: "0xreal_tx" as `0x${string}`,
      }));

      claimCallCount = 0;
      await service.processTransfer(makeTransferEvent());

      expect(easService.createAttestation).toHaveBeenCalledTimes(2);
      expect(webhookService.dispatch).toHaveBeenCalled();
      const [_, payload] = webhookService.dispatch.mock.calls[0];
      expect(payload.type).toBe("perk.reactivated");
    });

    test("does NOT reactivate when balance still below threshold", async () => {
      balanceService = createMockBalanceService(100n); // below 500n threshold
      service = new InvalidationService(
        db as any,
        balanceService as any,
        effectiveBalanceService as any,
        easService as any,
        webhookService as any
      );

      const revokedClaim = {
        ...ACTIVE_CLAIM,
        id: "revoked_claim_1",
        status: "REVOKED",
        revokedReason: "balance_below_threshold",
      };

      let claimCallCount = 0;
      db.query.claims.findMany.mockImplementation(async () => {
        claimCallCount++;
        if (claimCallCount === 1) return [];
        return [revokedClaim];
      });

      db.query.walletTokenTracking.findFirst.mockImplementation(async () => ({
        id: "tracking_1",
        firstSeenAt: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000),
        lastBalanceCheck: 100n,
      }));

      await service.processTransfer(makeTransferEvent());

      expect(easService.createAttestation).not.toHaveBeenCalled();
      expect(webhookService.dispatch).not.toHaveBeenCalled();
    });
  });
});
