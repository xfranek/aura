import { describe, it, expect } from "vitest";
import { checkPerks, type TokenBalances } from "../../src/services/perks";

describe("checkPerks", () => {
  it("returns unlocked=true when balance exceeds threshold", () => {
    const balances: TokenBalances = { TSLA: 11.2, AMZN: 5.0 };
    const previouslyUnlocked = new Set<string>();
    const result = checkPerks(balances, previouslyUnlocked);

    const tesla = result.find((p) => p.token === "TSLA");
    expect(tesla!.unlocked).toBe(true);
    expect(tesla!.progress).toBe(1.0);
  });

  it("returns unlocked=false when balance below threshold", () => {
    const balances: TokenBalances = { NFLX: 3.0 };
    const result = checkPerks(balances, new Set());
    const netflix = result.find((p) => p.token === "NFLX");
    expect(netflix!.unlocked).toBe(false);
    expect(netflix!.progress).toBeCloseTo(0.6);
  });

  it("detects newly unlocked perks", () => {
    const balances: TokenBalances = { TSLA: 11.0 };
    const previouslyUnlocked = new Set<string>();
    const result = checkPerks(balances, previouslyUnlocked);
    const tesla = result.find((p) => p.token === "TSLA");
    expect(tesla!.newlyUnlocked).toBe(true);
  });

  it("does not flag already-unlocked perks as new", () => {
    const balances: TokenBalances = { TSLA: 11.0 };
    const previouslyUnlocked = new Set(["TSLA"]);
    const result = checkPerks(balances, previouslyUnlocked);
    const tesla = result.find((p) => p.token === "TSLA");
    expect(tesla!.newlyUnlocked).toBe(false);
  });

  it("returns all perks with 0 balance for missing tokens", () => {
    const result = checkPerks({}, new Set());
    expect(result.length).toBe(7); // all 7 perk programs
    expect(result.every((p) => p.currentBalance === 0)).toBe(true);
  });
});
