import { describe, it, expect } from "vitest";
import { calculateCashback } from "../../src/services/cashback";

describe("calculateCashback", () => {
  const prices: Record<string, number> = {
    AMZN: 187.0,
    TSLA: 250.0,
    KO: 60.0,
  };

  it("returns 2% cashback for amazon in AMZN tokens", () => {
    const result = calculateCashback("amazon", 50.0, prices);
    expect(result).not.toBeNull();
    expect(result!.token).toBe("AMZN");
    expect(result!.rate).toBe(0.02);
    expect(result!.valueUsd).toBeCloseTo(1.0); // 2% of $50
    expect(result!.amount).toBeCloseTo(1.0 / 187.0); // $1 worth of AMZN
  });

  it("returns 5% cashback for coca-cola in KO tokens", () => {
    const result = calculateCashback("coca-cola", 100.0, prices);
    expect(result!.token).toBe("KO");
    expect(result!.rate).toBe(0.05);
    expect(result!.valueUsd).toBeCloseTo(5.0);
    expect(result!.amount).toBeCloseTo(5.0 / 60.0);
  });

  it("returns null for unrecognized merchant", () => {
    const result = calculateCashback("random-store", 50.0, prices);
    expect(result).toBeNull();
  });

  it("normalizes merchant name from webhook format", () => {
    const result = calculateCashback("AMAZON.COM MARKETPLACE", 25.0, prices);
    expect(result).not.toBeNull();
    expect(result!.token).toBe("AMZN");
  });

  it("handles zero amount", () => {
    const result = calculateCashback("amazon", 0, prices);
    expect(result!.valueUsd).toBe(0);
    expect(result!.amount).toBe(0);
  });

  it("uses rateOverride when provided (CLO)", () => {
    const result = calculateCashback("netflix", 22.99, { NFLX: 900.0 }, 1.0);
    expect(result).not.toBeNull();
    expect(result!.token).toBe("NFLX");
    expect(result!.rate).toBe(1.0);
    expect(result!.valueUsd).toBeCloseTo(22.99); // 100% of $22.99
    expect(result!.amount).toBeCloseTo(22.99 / 900.0);
  });

  it("uses default rate when no override", () => {
    const result = calculateCashback("netflix", 22.99, { NFLX: 900.0 });
    expect(result).not.toBeNull();
    expect(result!.rate).toBe(0.03); // default 3%
  });
});
