import { describe, expect, test } from "bun:test";
import {
  PERK_WEBHOOK_API_VERSION,
  buildPerkWebhookData,
  isPerkWebhookEnvelope,
  type PerkWebhookEnvelope,
  type BuildPerkWebhookDataParams,
} from "./contracts";

const basePerk = {
  id: "perk_1",
  partnerId: "partner_1",
  name: "Test Perk",
  description: null,
  benefitType: "discount",
  benefitValue: "10%",
  tokenSymbol: "USDC",
  tokenAddress: "0xtoken",
  chain: 1,
  minBalance: "100",
  minHoldDays: 0,
  onChainPerkId: 42,
};

const baseSubject = {
  userId: "user_1",
  walletAddress: "0xwallet",
};

const baseClaim = {
  id: "claim_1",
  attestationUid: "0xatt",
  previousClaimId: null,
};

const baseEntitlement = {
  status: "active" as const,
  reason: "claimed" as const,
};

const baseBalance = {
  current: "200",
  required: "100",
  previous: null,
};

function makeEnvelope(
  overrides?: Partial<PerkWebhookEnvelope>
): PerkWebhookEnvelope {
  return {
    id: "evt_1",
    type: "perk.activated",
    apiVersion: PERK_WEBHOOK_API_VERSION,
    createdAt: "2026-04-01T00:00:00Z",
    data: buildPerkWebhookData({
      perk: basePerk,
      subject: baseSubject,
      claim: baseClaim,
      entitlement: baseEntitlement,
      balance: baseBalance,
    }),
    ...overrides,
  };
}

describe("buildPerkWebhookData", () => {
  test("builds data with all fields", () => {
    const data = buildPerkWebhookData({
      perk: basePerk,
      subject: baseSubject,
      claim: baseClaim,
      entitlement: baseEntitlement,
      balance: baseBalance,
    });

    expect(data.perk).toEqual(basePerk);
    expect(data.subject).toEqual(baseSubject);
    expect(data.claim).toEqual(baseClaim);
    expect(data.entitlement).toEqual(baseEntitlement);
    expect(data.balance).toEqual(baseBalance);
  });

  test("defaults transaction fields to null", () => {
    const data = buildPerkWebhookData({
      perk: basePerk,
      subject: baseSubject,
      claim: baseClaim,
      entitlement: baseEntitlement,
      balance: baseBalance,
    });

    expect(data.transaction).toEqual({
      claimTxHash: null,
      transferTxHash: null,
    });
  });

  test("defaults timestamps fields to null", () => {
    const data = buildPerkWebhookData({
      perk: basePerk,
      subject: baseSubject,
      claim: baseClaim,
      entitlement: baseEntitlement,
      balance: baseBalance,
    });

    expect(data.timestamps).toEqual({
      claimedAt: null,
      revokedAt: null,
      reactivatedAt: null,
      reactivationEligibleAt: null,
    });
  });

  test("merges partial transaction overrides", () => {
    const data = buildPerkWebhookData({
      perk: basePerk,
      subject: baseSubject,
      claim: baseClaim,
      entitlement: baseEntitlement,
      balance: baseBalance,
      transaction: { claimTxHash: "0xtx" },
    });

    expect(data.transaction).toEqual({
      claimTxHash: "0xtx",
      transferTxHash: null,
    });
  });

  test("merges partial timestamps overrides", () => {
    const data = buildPerkWebhookData({
      perk: basePerk,
      subject: baseSubject,
      claim: baseClaim,
      entitlement: baseEntitlement,
      balance: baseBalance,
      timestamps: { claimedAt: "2026-04-01T00:00:00Z" },
    });

    expect(data.timestamps).toEqual({
      claimedAt: "2026-04-01T00:00:00Z",
      revokedAt: null,
      reactivatedAt: null,
      reactivationEligibleAt: null,
    });
  });
});

describe("isPerkWebhookEnvelope", () => {
  test("returns true for valid envelope", () => {
    expect(isPerkWebhookEnvelope(makeEnvelope())).toBe(true);
  });

  test("returns true for all event types", () => {
    expect(
      isPerkWebhookEnvelope(makeEnvelope({ type: "perk.activated" }))
    ).toBe(true);
    expect(
      isPerkWebhookEnvelope(makeEnvelope({ type: "perk.revoked" }))
    ).toBe(true);
    expect(
      isPerkWebhookEnvelope(makeEnvelope({ type: "perk.reactivated" }))
    ).toBe(true);
  });

  test("returns false for null", () => {
    expect(isPerkWebhookEnvelope(null)).toBe(false);
  });

  test("returns false for undefined", () => {
    expect(isPerkWebhookEnvelope(undefined)).toBe(false);
  });

  test("returns false for non-object", () => {
    expect(isPerkWebhookEnvelope("string")).toBe(false);
    expect(isPerkWebhookEnvelope(123)).toBe(false);
    expect(isPerkWebhookEnvelope(true)).toBe(false);
  });

  test("returns false for empty object", () => {
    expect(isPerkWebhookEnvelope({})).toBe(false);
  });

  test("returns false for missing id", () => {
    const e = makeEnvelope();
    const { id: _, ...rest } = e;
    expect(isPerkWebhookEnvelope(rest)).toBe(false);
  });

  test("returns false for missing type", () => {
    const e = makeEnvelope();
    const { type: _, ...rest } = e;
    expect(isPerkWebhookEnvelope(rest)).toBe(false);
  });

  test("returns false for wrong apiVersion", () => {
    expect(
      isPerkWebhookEnvelope({ ...makeEnvelope(), apiVersion: "wrong" })
    ).toBe(false);
  });

  test("returns false for missing createdAt", () => {
    const e = makeEnvelope();
    const { createdAt: _, ...rest } = e;
    expect(isPerkWebhookEnvelope(rest)).toBe(false);
  });

  test("returns false for missing data", () => {
    const e = makeEnvelope();
    const { data: _, ...rest } = e;
    expect(isPerkWebhookEnvelope(rest)).toBe(false);
  });

  test("returns false for missing data.claim.id", () => {
    const e = makeEnvelope();
    const modified = {
      ...e,
      data: { ...e.data, claim: { ...e.data.claim, id: undefined } },
    };
    expect(isPerkWebhookEnvelope(modified)).toBe(false);
  });

  test("returns false for missing data.perk.id", () => {
    const e = makeEnvelope();
    const modified = {
      ...e,
      data: { ...e.data, perk: { ...e.data.perk, id: undefined } },
    };
    expect(isPerkWebhookEnvelope(modified)).toBe(false);
  });

  test("returns false for missing data.subject.walletAddress", () => {
    const e = makeEnvelope();
    const modified = {
      ...e,
      data: {
        ...e.data,
        subject: { ...e.data.subject, walletAddress: undefined },
      },
    };
    expect(isPerkWebhookEnvelope(modified)).toBe(false);
  });

  test("returns false for missing data.entitlement.status", () => {
    const e = makeEnvelope();
    const modified = {
      ...e,
      data: {
        ...e.data,
        entitlement: { ...e.data.entitlement, status: undefined },
      },
    };
    expect(isPerkWebhookEnvelope(modified)).toBe(false);
  });
});
