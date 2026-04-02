import { describe, expect, test } from "bun:test";
import { getNextRetryAt, MAX_ATTEMPTS } from "./retry";

describe("MAX_ATTEMPTS", () => {
  test("is 7", () => {
    expect(MAX_ATTEMPTS).toBe(7);
  });
});

describe("getNextRetryAt", () => {
  test("attempt 0 returns immediate retry (0ms delay)", () => {
    const before = Date.now();
    const result = getNextRetryAt(0);
    expect(result).not.toBeNull();
    // Immediate retry: should be ~now
    expect(result!.getTime()).toBeGreaterThanOrEqual(before);
    expect(result!.getTime()).toBeLessThanOrEqual(before + 100);
  });

  test("attempt 1 returns ~1 minute delay", () => {
    const before = Date.now();
    const result = getNextRetryAt(1);
    expect(result).not.toBeNull();
    const delay = result!.getTime() - before;
    // 60_000ms = 1 minute, allow some tolerance
    expect(delay).toBeGreaterThanOrEqual(59_900);
    expect(delay).toBeLessThanOrEqual(60_100);
  });

  test("attempt 2 returns ~5 minute delay", () => {
    const before = Date.now();
    const result = getNextRetryAt(2);
    expect(result).not.toBeNull();
    const delay = result!.getTime() - before;
    expect(delay).toBeGreaterThanOrEqual(299_900);
    expect(delay).toBeLessThanOrEqual(300_100);
  });

  test("attempt 3 returns ~30 minute delay", () => {
    const before = Date.now();
    const result = getNextRetryAt(3);
    expect(result).not.toBeNull();
    const delay = result!.getTime() - before;
    expect(delay).toBeGreaterThanOrEqual(1_799_900);
    expect(delay).toBeLessThanOrEqual(1_800_100);
  });

  test("attempt 4 returns ~2 hour delay", () => {
    const before = Date.now();
    const result = getNextRetryAt(4);
    expect(result).not.toBeNull();
    const delay = result!.getTime() - before;
    expect(delay).toBeGreaterThanOrEqual(7_199_900);
    expect(delay).toBeLessThanOrEqual(7_200_100);
  });

  test("attempt 5 returns ~8 hour delay", () => {
    const before = Date.now();
    const result = getNextRetryAt(5);
    expect(result).not.toBeNull();
    const delay = result!.getTime() - before;
    expect(delay).toBeGreaterThanOrEqual(28_799_900);
    expect(delay).toBeLessThanOrEqual(28_800_100);
  });

  test("attempt 6 returns ~24 hour delay", () => {
    const before = Date.now();
    const result = getNextRetryAt(6);
    expect(result).not.toBeNull();
    const delay = result!.getTime() - before;
    expect(delay).toBeGreaterThanOrEqual(86_399_900);
    expect(delay).toBeLessThanOrEqual(86_400_100);
  });

  test("attempt 7 (MAX_ATTEMPTS) returns null", () => {
    expect(getNextRetryAt(7)).toBeNull();
  });

  test("attempt beyond MAX_ATTEMPTS returns null", () => {
    expect(getNextRetryAt(8)).toBeNull();
    expect(getNextRetryAt(100)).toBeNull();
  });
});
