import { describe, expect, test } from "bun:test";
import {
  getTokenByAddress,
  getTokenBySymbol,
  buildTokenRegistry,
  SUPPORTED_TOKENS,
} from "./tokens";
import { ChainId } from "./chains";

describe("SUPPORTED_TOKENS", () => {
  test("contains tokens from INK Sepolia", () => {
    expect(SUPPORTED_TOKENS.length).toBeGreaterThan(0);
    for (const token of SUPPORTED_TOKENS) {
      expect(token.chain).toBe(ChainId.INK_SEPOLIA);
      expect(token.address).toStartWith("0x");
      expect(token.symbol).toBeTruthy();
      expect(token.decimals).toBe(18);
    }
  });
});

describe("getTokenByAddress", () => {
  test("finds token by lowercase address", () => {
    const token = SUPPORTED_TOKENS[0];
    const found = getTokenByAddress(token.address.toLowerCase(), token.chain);
    expect(found).toBeDefined();
    expect(found!.symbol).toBe(token.symbol);
  });

  test("finds token by mixed-case address (case insensitive)", () => {
    const token = SUPPORTED_TOKENS[0];
    const found = getTokenByAddress(token.address, token.chain);
    expect(found).toBeDefined();
    expect(found!.symbol).toBe(token.symbol);
  });

  test("returns undefined for unknown address", () => {
    expect(
      getTokenByAddress("0x0000000000000000000000000000000000000000", ChainId.INK_SEPOLIA)
    ).toBeUndefined();
  });

  test("returns undefined for wrong chain", () => {
    const token = SUPPORTED_TOKENS[0];
    expect(getTokenByAddress(token.address, 999999)).toBeUndefined();
  });
});

describe("getTokenBySymbol", () => {
  test("finds token by symbol and chain", () => {
    const token = SUPPORTED_TOKENS[0];
    const found = getTokenBySymbol(token.symbol, token.chain);
    expect(found).toBeDefined();
    expect(found!.address).toBe(token.address);
  });

  test("returns undefined for unknown symbol", () => {
    expect(getTokenBySymbol("DOESNOTEXIST", ChainId.INK_SEPOLIA)).toBeUndefined();
  });

  test("returns undefined for wrong chain", () => {
    const token = SUPPORTED_TOKENS[0];
    expect(getTokenBySymbol(token.symbol, 999999)).toBeUndefined();
  });
});

describe("buildTokenRegistry", () => {
  test("builds a map keyed by lowercase address", () => {
    const registry = buildTokenRegistry();
    expect(registry.size).toBeGreaterThan(0);

    for (const token of SUPPORTED_TOKENS) {
      const entry = registry.get(token.address.toLowerCase());
      expect(entry).toBeDefined();
      expect(entry!.symbol).toBe(token.symbol);
      expect(entry!.decimals).toBe(token.decimals);
    }
  });
});
