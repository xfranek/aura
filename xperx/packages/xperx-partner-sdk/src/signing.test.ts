import { describe, expect, test } from "bun:test";
import { signWebhookPayload, verifyWebhookSignature } from "./signing";

const SECRET = "whsec_test_secret_key";
const PAYLOAD = '{"id":"evt_1","type":"perk.activated"}';

describe("signWebhookPayload", () => {
  test("returns header with t= and v1= parts", async () => {
    const header = await signWebhookPayload(PAYLOAD, SECRET, 1000000);
    expect(header).toStartWith("t=1000000,v1=");
  });

  test("signature is deterministic for same inputs", async () => {
    const h1 = await signWebhookPayload(PAYLOAD, SECRET, 1000000);
    const h2 = await signWebhookPayload(PAYLOAD, SECRET, 1000000);
    expect(h1).toBe(h2);
  });

  test("different payloads produce different signatures", async () => {
    const h1 = await signWebhookPayload("payload_a", SECRET, 1000000);
    const h2 = await signWebhookPayload("payload_b", SECRET, 1000000);
    expect(h1).not.toBe(h2);
  });

  test("different secrets produce different signatures", async () => {
    const h1 = await signWebhookPayload(PAYLOAD, "secret_a", 1000000);
    const h2 = await signWebhookPayload(PAYLOAD, "secret_b", 1000000);
    expect(h1).not.toBe(h2);
  });

  test("different timestamps produce different signatures", async () => {
    const h1 = await signWebhookPayload(PAYLOAD, SECRET, 1000000);
    const h2 = await signWebhookPayload(PAYLOAD, SECRET, 2000000);
    expect(h1).not.toBe(h2);
  });

  test("v1 part is hex string", async () => {
    const header = await signWebhookPayload(PAYLOAD, SECRET, 1000000);
    const v1 = header.split(",v1=")[1];
    expect(v1).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("verifyWebhookSignature", () => {
  test("valid signature returns isValid true", async () => {
    const header = await signWebhookPayload(PAYLOAD, SECRET, 1000000);
    const result = await verifyWebhookSignature(PAYLOAD, header, SECRET, {
      now: 1000000,
    });
    expect(result).toEqual({ isValid: true, timestamp: 1000000 });
  });

  test("valid within tolerance window", async () => {
    const header = await signWebhookPayload(PAYLOAD, SECRET, 1000000);
    const result = await verifyWebhookSignature(PAYLOAD, header, SECRET, {
      now: 1000200,
      toleranceSeconds: 300,
    });
    expect(result.isValid).toBe(true);
  });

  test("invalid header format returns invalid_header", async () => {
    const result = await verifyWebhookSignature(PAYLOAD, "garbage", SECRET);
    expect(result).toEqual({
      isValid: false,
      timestamp: null,
      reason: "invalid_header",
    });
  });

  test("missing v1= part returns invalid_header", async () => {
    const result = await verifyWebhookSignature(PAYLOAD, "t=1000000", SECRET);
    expect(result).toEqual({
      isValid: false,
      timestamp: null,
      reason: "invalid_header",
    });
  });

  test("missing t= part returns invalid_header", async () => {
    const result = await verifyWebhookSignature(PAYLOAD, "v1=abcdef", SECRET);
    expect(result).toEqual({
      isValid: false,
      timestamp: null,
      reason: "invalid_header",
    });
  });

  test("non-numeric timestamp returns invalid_header", async () => {
    const result = await verifyWebhookSignature(
      PAYLOAD,
      "t=notanumber,v1=abcdef",
      SECRET
    );
    expect(result).toEqual({
      isValid: false,
      timestamp: null,
      reason: "invalid_header",
    });
  });

  test("timestamp out of tolerance returns timestamp_out_of_tolerance", async () => {
    const header = await signWebhookPayload(PAYLOAD, SECRET, 1000000);
    const result = await verifyWebhookSignature(PAYLOAD, header, SECRET, {
      now: 1000000 + 600,
      toleranceSeconds: 300,
    });
    expect(result).toEqual({
      isValid: false,
      timestamp: 1000000,
      reason: "timestamp_out_of_tolerance",
    });
  });

  test("timestamp in the future beyond tolerance returns timestamp_out_of_tolerance", async () => {
    const header = await signWebhookPayload(PAYLOAD, SECRET, 2000000);
    const result = await verifyWebhookSignature(PAYLOAD, header, SECRET, {
      now: 1000000,
      toleranceSeconds: 300,
    });
    expect(result).toEqual({
      isValid: false,
      timestamp: 2000000,
      reason: "timestamp_out_of_tolerance",
    });
  });

  test("wrong secret returns signature_mismatch", async () => {
    const header = await signWebhookPayload(PAYLOAD, SECRET, 1000000);
    const result = await verifyWebhookSignature(
      PAYLOAD,
      header,
      "wrong_secret",
      { now: 1000000 }
    );
    expect(result).toEqual({
      isValid: false,
      timestamp: 1000000,
      reason: "signature_mismatch",
    });
  });

  test("tampered payload returns signature_mismatch", async () => {
    const header = await signWebhookPayload(PAYLOAD, SECRET, 1000000);
    const result = await verifyWebhookSignature(
      PAYLOAD + "tampered",
      header,
      SECRET,
      { now: 1000000 }
    );
    expect(result).toEqual({
      isValid: false,
      timestamp: 1000000,
      reason: "signature_mismatch",
    });
  });

  test("custom tolerance is respected", async () => {
    const header = await signWebhookPayload(PAYLOAD, SECRET, 1000000);
    // 10s tolerance, 5s drift — should pass
    const ok = await verifyWebhookSignature(PAYLOAD, header, SECRET, {
      now: 1000005,
      toleranceSeconds: 10,
    });
    expect(ok.isValid).toBe(true);

    // 10s tolerance, 15s drift — should fail
    const fail = await verifyWebhookSignature(PAYLOAD, header, SECRET, {
      now: 1000015,
      toleranceSeconds: 10,
    });
    expect(fail.isValid).toBe(false);
    expect(fail.reason).toBe("timestamp_out_of_tolerance");
  });
});
