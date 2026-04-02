export interface VerifyWebhookSignatureResult {
  isValid: boolean;
  timestamp: number | null;
  reason?: "invalid_header" | "timestamp_out_of_tolerance" | "signature_mismatch";
}

function buildSignedPayload(payload: string, timestamp: number): string {
  return `${timestamp}.${payload}`;
}

function safeCompare(left: string, right: string): boolean {
  if (left.length !== right.length) return false;

  let mismatch = 0;
  for (let index = 0; index < left.length; index += 1) {
    mismatch |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }

  return mismatch === 0;
}

function parseSignatureHeader(
  signatureHeader: string
): { timestamp: number; signature: string } | null {
  const parts = signatureHeader.split(",").map((part) => part.trim());
  const timestampPart = parts.find((part) => part.startsWith("t="));
  const signaturePart = parts.find((part) => part.startsWith("v1="));

  if (!timestampPart || !signaturePart) {
    return null;
  }

  const timestamp = Number(timestampPart.slice(2));
  const signature = signaturePart.slice(3);
  if (!Number.isFinite(timestamp) || !signature) {
    return null;
  }

  return { timestamp, signature };
}

export async function signWebhookPayload(
  payload: string,
  secret: string,
  timestamp: number
): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );

  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(buildSignedPayload(payload, timestamp))
  );

  const hex = Array.from(new Uint8Array(signature))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");

  return `t=${timestamp},v1=${hex}`;
}

export async function verifyWebhookSignature(
  payload: string,
  signatureHeader: string,
  secret: string,
  options?: { toleranceSeconds?: number; now?: number }
): Promise<VerifyWebhookSignatureResult> {
  const parsed = parseSignatureHeader(signatureHeader);
  if (!parsed) {
    return { isValid: false, timestamp: null, reason: "invalid_header" };
  }

  const toleranceSeconds = options?.toleranceSeconds ?? 300;
  const now = options?.now ?? Math.floor(Date.now() / 1000);
  if (Math.abs(now - parsed.timestamp) > toleranceSeconds) {
    return {
      isValid: false,
      timestamp: parsed.timestamp,
      reason: "timestamp_out_of_tolerance",
    };
  }

  const expected = await signWebhookPayload(payload, secret, parsed.timestamp);
  const expectedSignature = parseSignatureHeader(expected)?.signature;
  if (!expectedSignature || !safeCompare(expectedSignature, parsed.signature)) {
    return {
      isValid: false,
      timestamp: parsed.timestamp,
      reason: "signature_mismatch",
    };
  }

  return { isValid: true, timestamp: parsed.timestamp };
}
