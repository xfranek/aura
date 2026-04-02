import { describe, it, expect, vi, beforeEach } from "vitest";

// Mock external dependencies
vi.mock("../../src/lib/euler", () => ({
  borrowUSDC: vi.fn().mockResolvedValue("0xborrow_hash"),
  mintToken: vi.fn().mockResolvedValue("0xmint_hash"),
  depositToVault: vi.fn().mockResolvedValue("0xdeposit_hash"),
  getPrice: vi.fn().mockResolvedValue(187000000n), // $187 in 6 decimals
  getVaultBalance: vi.fn().mockResolvedValue(11200000000000000000n), // 11.2 tokens
  getAccountState: vi.fn().mockResolvedValue({
    totalCollateralValueUSD: 47250,
    totalDebtUSD: 300,
    netBalanceUSD: 46950,
    availableBorrowUSD: 35000,
    positions: [],
  }),
}));

vi.mock("../../src/lib/bridge", () => ({
  getCardAccount: vi.fn().mockResolvedValue({
    balances: { available: { amount: "30000.00" } },
    funding_instructions: { address: "SoLaNaFaKeAdDrEsS", chain: "solana", currency: "usdc" },
  }),
}));

vi.mock("../../src/lib/ws", () => ({
  broadcast: vi.fn(),
}));

vi.mock("../../src/lib/solana", () => ({
  getUsdcBalance: vi.fn().mockResolvedValue(50000),
  sendUsdcToAddress: vi.fn().mockResolvedValue("fake_solana_sig"),
}));

// Mock DB — handle both user queries (.limit()) and perk queries (no .limit())
vi.mock("../../src/db", () => {
  const fakeUser = {
    id: "user-1",
    walletAddress: "0xuser",
    walletEncryptedKey: "encrypted",
    bridgeCustomerId: "bridge-cust-1",
    bridgeCardAccountId: "bridge-card-1",
  };

  // A thenable array that also has .limit() for user queries
  function makeQueryResult(data: unknown[]) {
    const result = Object.assign([...data], {
      limit: vi.fn().mockResolvedValue(data),
      then: (resolve: (v: unknown[]) => void) => resolve(data),
    });
    return result;
  }

  return {
    db: {
      select: vi.fn().mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockImplementation(() => {
            // Returns array (for perk_unlocks without .limit()) and supports .limit() (for users)
            return makeQueryResult([fakeUser]);
          }),
        }),
      }),
      insert: vi.fn().mockReturnValue({
        values: vi.fn().mockReturnValue({
          returning: vi.fn().mockResolvedValue([{ id: "tx-1" }]),
        }),
      }),
    },
  };
});

vi.mock("../../src/lib/wallet", () => ({
  decryptKey: vi.fn().mockReturnValue("0xfake_private_key"),
}));

import { processPayment } from "../../src/services/payment";
import * as euler from "../../src/lib/euler";
import { broadcast } from "../../src/lib/ws";

describe("processPayment", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("executes full payment flow for recognized merchant", async () => {
    const result = await processPayment({
      userId: "user-1",
      merchant: "amazon",
      amountUsd: 50,
    });

    expect(result.merchant).toBe("amazon");
    expect(result.amountUsd).toBe(50);
    expect(result.cashback).not.toBeNull();
    expect(result.cashback!.token).toBe("AMZN");
    expect(result.cashback!.valueUsd).toBeCloseTo(1.0);
    expect(euler.borrowUSDC).toHaveBeenCalledWith("0xfake_private_key", 50);
    expect(euler.mintToken).toHaveBeenCalled();
    expect(euler.depositToVault).toHaveBeenCalled();
    expect(broadcast).toHaveBeenCalledWith("user-1", expect.objectContaining({ type: "payment" }));
  });

  it("handles unrecognized merchant — no cashback", async () => {
    const result = await processPayment({
      userId: "user-1",
      merchant: "random-store",
      amountUsd: 25,
    });

    expect(result.cashback).toBeNull();
    expect(euler.borrowUSDC).toHaveBeenCalled();
    expect(euler.mintToken).not.toHaveBeenCalled();
  });
});
