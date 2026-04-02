import { describe, expect, test } from "bun:test";
import { requireUser, requirePartner, requireAuth } from "./auth.middleware";

describe("requireUser", () => {
  test("does not throw when user is present", () => {
    expect(() =>
      requireUser({ user: { userId: "u1", address: "0xabc", chain: 1 } })
    ).not.toThrow();
  });

  test("throws when user is null", () => {
    expect(() => requireUser({ user: null })).toThrow(
      "User authentication required"
    );
  });
});

describe("requirePartner", () => {
  test("does not throw when partner is present", () => {
    expect(() =>
      requirePartner({ partner: { partnerId: "p1" } })
    ).not.toThrow();
  });

  test("throws when partner is null", () => {
    expect(() => requirePartner({ partner: null })).toThrow(
      "Partner authentication required"
    );
  });
});

describe("requireAuth", () => {
  test("does not throw when user is present", () => {
    expect(() =>
      requireAuth({
        user: { userId: "u1", address: "0xabc", chain: 1 },
        partner: null,
      })
    ).not.toThrow();
  });

  test("does not throw when partner is present", () => {
    expect(() =>
      requireAuth({ user: null, partner: { partnerId: "p1" } })
    ).not.toThrow();
  });

  test("does not throw when both are present", () => {
    expect(() =>
      requireAuth({
        user: { userId: "u1", address: "0xabc", chain: 1 },
        partner: { partnerId: "p1" },
      })
    ).not.toThrow();
  });

  test("throws when both are null", () => {
    expect(() =>
      requireAuth({ user: null, partner: null })
    ).toThrow("Authentication required");
  });
});
