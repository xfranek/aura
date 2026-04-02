import { SignJWT, jwtVerify } from "jose";
import { createHash } from "crypto";

const secret = new TextEncoder().encode(process.env.JOSE_SECRET ?? "dev");

export function hashPassword(password: string): string {
  return createHash("sha256")
    .update(password + process.env.JOSE_SECRET)
    .digest("hex");
}

export function verifyPassword(password: string, hash: string): boolean {
  return hashPassword(password) === hash;
}

export async function createToken(userId: string): Promise<string> {
  return new SignJWT({ sub: userId })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("24h")
    .sign(secret);
}

export async function verifyToken(
  token: string,
): Promise<{ sub: string } | null> {
  try {
    const { payload } = await jwtVerify(token, secret);
    return payload as { sub: string };
  } catch {
    return null;
  }
}
