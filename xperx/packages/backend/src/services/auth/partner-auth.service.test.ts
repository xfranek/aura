import { describe, expect, test, beforeEach, mock } from "bun:test";
import { PartnerAuthService } from "./partner-auth.service";
import { generateApiKey, hashSecret } from "../../utils/crypto";

function createMockDb(partnerData: any = null) {
  return {
    query: {
      partners: {
        findFirst: mock(async () => partnerData),
      },
    },
  };
}

describe("PartnerAuthService", () => {
  describe("authenticate", () => {
    test("throws on invalid API key format", async () => {
      const db = createMockDb();
      const service = new PartnerAuthService(db as any);

      await expect(service.authenticate("garbage")).rejects.toThrow("Invalid API key");
    });

    test("throws on missing prefix", async () => {
      const db = createMockDb();
      const service = new PartnerAuthService(db as any);

      await expect(service.authenticate("keyid.secret")).rejects.toThrow("Invalid API key");
    });

    test("throws when partner not found in DB", async () => {
      const db = createMockDb(null);
      const service = new PartnerAuthService(db as any);

      const key = generateApiKey("sk_live");
      await expect(service.authenticate(key)).rejects.toThrow("Invalid API key");
    });

    test("throws when secret does not match hash", async () => {
      // Generate a real key but store a hash of a DIFFERENT key
      const wrongHash = await hashSecret("completely_different_secret");
      const db = createMockDb({
        id: "partner_1",
        secretKeyId: "somekeyid",
        secretKeyHash: wrongHash,
        isActive: true,
      });
      const service = new PartnerAuthService(db as any);

      const key = generateApiKey("sk_live");
      // Override the DB mock to return a partner with matching keyId but wrong hash
      const parsed = key.match(/^sk_live_([^.]+)\.(.+)$/)!;
      db.query.partners.findFirst.mockImplementation(async () => ({
        id: "partner_1",
        secretKeyId: parsed[1],
        secretKeyHash: wrongHash,
        isActive: true,
      }));

      await expect(service.authenticate(key)).rejects.toThrow("Invalid API key");
    });

    test("returns token and partnerId on valid key", async () => {
      const key = generateApiKey("sk_live");
      const keyHash = await hashSecret(key);
      const parsed = key.match(/^sk_live_([^.]+)\.(.+)$/)!;

      const db = createMockDb({
        id: "partner_1",
        secretKeyId: parsed[1],
        secretKeyHash: keyHash,
        isActive: true,
      });
      const service = new PartnerAuthService(db as any);

      const result = await service.authenticate(key);
      expect(result.partnerId).toBe("partner_1");
      expect(result.token).toBeTruthy();
      // Token should be a JWT (3 dot-separated base64 segments)
      expect(result.token.split(".")).toHaveLength(3);
    });
  });

  describe("findPartnerById", () => {
    test("returns partner when found", async () => {
      const partner = { id: "partner_1", companyName: "TestCo" };
      const db = createMockDb(partner);
      const service = new PartnerAuthService(db as any);

      const result = await service.findPartnerById("partner_1");
      expect(result).toEqual(partner);
    });

    test("returns null/undefined when not found", async () => {
      const db = createMockDb(null);
      const service = new PartnerAuthService(db as any);

      const result = await service.findPartnerById("nonexistent");
      expect(result).toBeFalsy();
    });
  });
});
