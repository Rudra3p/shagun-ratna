import { SignJWT, jwtVerify } from "jose";
import { getCloudflareContext } from "@opennextjs/cloudflare";

const textEncoder = new TextEncoder();

async function getSecret(name: "JWT_SECRET" | "JWT_REFRESH_SECRET"): Promise<string> {
  const fromProcess = process.env[name];
  if (fromProcess) return fromProcess;

  try {
    const { env } = await getCloudflareContext({ async: true });
    const fromEnv = env?.[name];
    if (typeof fromEnv === "string" && fromEnv.length > 0) return fromEnv;
  } catch {
    // Fall through to missing-secret error
  }

  throw new Error(`Configuration Error: ${name} is missing.`);
}

// Cloudflare Workers Free Tier enforces a 10ms CPU limit per request and caps
// Web Crypto PBKDF2 at 100,000 iterations. 10,000 iterations keeps password
// hashing/verification well inside the CPU budget while storing the iteration
// count in each hash so it can be tuned later without breaking existing hashes.
// Admin login is additionally gated by 5-attempt lockout + email OTP verification.
const PBKDF2_ITERATIONS = 10000;
const PBKDF2_KEY_BITS = 256;
const SALT_BYTES = 16;
const HASH_PREFIX = "pbkdf2";

export interface TokenPayload {
  id: string;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function hexToBytes(hex: string): Uint8Array | null {
  if (hex.length === 0 || hex.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(hex)) {
    return null;
  }
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

async function derivePbkdf2Bits(
  password: string,
  salt: Uint8Array,
  iterations: number
): Promise<Uint8Array> {
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    textEncoder.encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );

  // Copy into a fresh ArrayBuffer-backed Uint8Array for strict TS BufferSource compatibility
  const saltBuffer = new Uint8Array(salt).buffer;

  const derived = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: saltBuffer,
      iterations,
      hash: "SHA-256",
    },
    keyMaterial,
    PBKDF2_KEY_BITS
  );

  return new Uint8Array(derived);
}

/**
 * Hashes a plaintext password using native Web Crypto PBKDF2-SHA256.
 * Format: `pbkdf2$<iterations>$<saltHex>$<hashHex>`
 */
export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const hashBytes = await derivePbkdf2Bits(password, salt, PBKDF2_ITERATIONS);
  return `${HASH_PREFIX}$${PBKDF2_ITERATIONS}$${bytesToHex(salt)}$${bytesToHex(hashBytes)}`;
}

/**
 * Verifies a plaintext password against a stored PBKDF2 hash in constant time.
 */
export async function verifyPassword(
  password: string,
  storedHash: string
): Promise<boolean> {
  if (!password || !storedHash) return false;

  const parts = storedHash.split("$");
  if (parts.length !== 4 || parts[0] !== HASH_PREFIX) {
    return false;
  }

  const iterations = Number(parts[1]);
  if (!Number.isInteger(iterations) || iterations <= 0 || iterations > 100000) {
    return false;
  }

  const salt = hexToBytes(parts[2]);
  const expected = hexToBytes(parts[3]);
  if (!salt || !expected || expected.length !== PBKDF2_KEY_BITS / 8) {
    return false;
  }

  const derived = await derivePbkdf2Bits(password, salt, iterations);
  return constantTimeEqual(derived, expected);
}

/**
 * Signs a short-lived (15m) HS256 admin access token using `jose`.
 */
export async function signAccessToken(adminId: string): Promise<string> {
  const secret = await getSecret("JWT_SECRET");

  return new SignJWT({ id: String(adminId) })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("15m")
    .sign(textEncoder.encode(secret));
}

/**
 * Signs a long-lived (7d) HS256 admin refresh token using `jose`.
 */
export async function signRefreshToken(adminId: string): Promise<string> {
  const secret = await getSecret("JWT_REFRESH_SECRET");

  return new SignJWT({ id: String(adminId) })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("7d")
    .sign(textEncoder.encode(secret));
}

/**
 * Verifies an HS256 admin refresh token using `jose` and returns `{ id }`.
 */
export async function verifyRefreshToken(token: string): Promise<TokenPayload> {
  const secret = await getSecret("JWT_REFRESH_SECRET");

  const { payload } = await jwtVerify(token, textEncoder.encode(secret), {
    algorithms: ["HS256"],
  });

  if (typeof payload.id !== "string" || !payload.id) {
    throw new Error("Invalid refresh token payload");
  }

  return { id: payload.id };
}
