import { describe, expect, test } from "bun:test";
import {
  serializeClaim,
  serializeEligiblePerk,
  serializePerk,
} from "./perk-response";

describe("perk response serialization", () => {
  test("serializes perk balances before JSON encoding", async () => {
    const response = Response.json({
      perks: [
        serializePerk({
          id: "perk_1",
          name: "Premium Access",
          minBalance: 100000000000000000000n,
          minHoldDays: 7,
        }),
      ],
    });

    await expect(response.json()).resolves.toEqual({
      perks: [
        {
          id: "perk_1",
          name: "Premium Access",
          minBalance: "100000000000000000000",
          minHoldDays: 7,
        },
      ],
    });
  });

  test("serializes claims with nested perks before JSON encoding", async () => {
    const response = Response.json({
      claims: [
        serializeClaim({
          id: "claim_1",
          status: "ACTIVE",
          balanceAtClaim: 150000000000000000000n,
          balanceAtRevocation: null,
          perk: {
            id: "perk_1",
            minBalance: 100000000000000000000n,
            name: "Premium Access",
          },
        }),
      ],
    });

    await expect(response.json()).resolves.toEqual({
      claims: [
        {
          id: "claim_1",
          status: "ACTIVE",
          balanceAtClaim: "150000000000000000000",
          balanceAtRevocation: null,
          perk: {
            id: "perk_1",
            minBalance: "100000000000000000000",
            name: "Premium Access",
          },
        },
      ],
    });
  });

  test("serializes eligible perks with nested bigint balances", async () => {
    const response = Response.json({
      eligible: [
        serializeEligiblePerk({
          perk: {
            id: "perk_1",
            minBalance: 100000000000000000000n,
            name: "Premium Access",
          },
          currentBalance: 0,
          eligible: false,
          meetsHoldingPeriod: false,
        }),
      ],
    });

    await expect(response.json()).resolves.toEqual({
      eligible: [
        {
          perk: {
            id: "perk_1",
            minBalance: "100000000000000000000",
            name: "Premium Access",
          },
          currentBalance: "0",
          eligible: false,
          meetsHoldingPeriod: false,
        },
      ],
    });
  });
});
