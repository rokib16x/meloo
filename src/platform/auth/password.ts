import { randomBytes, scrypt as scryptCb, timingSafeEqual, type ScryptOptions } from "node:crypto";

// scrypt from Node's standard library (no native dependency). Parameters are stored in each hash,
// so they can be raised later without breaking existing passwords.
const N = 2 ** 16;
const R = 8;
const P = 2;
const KEYLEN = 32;
export const MIN_PASSWORD_LENGTH = 10;

const derive = (password: string, salt: Buffer, n: number, r: number, p: number): Promise<Buffer> =>
  new Promise((resolve, reject) => {
    const opts: ScryptOptions = { N: n, r, p, maxmem: 256 * 1024 * 1024 };
    scryptCb(password.normalize("NFKC"), salt, KEYLEN, opts, (err, key) => (err ? reject(err) : resolve(key)));
  });

/** What a company asks of passwords on top of the baseline. */
export interface PasswordPolicy { minLength: number; requireMixedCase: boolean; requireDigit: boolean; requireSymbol: boolean }
export const DEFAULT_POLICY: PasswordPolicy = { minLength: MIN_PASSWORD_LENGTH, requireMixedCase: false, requireDigit: false, requireSymbol: false };
/** A password that breaks the company's policy; the message says how. */
export class PasswordPolicyError extends Error {}

export function checkPasswordPolicy(password: string, policy: PasswordPolicy = DEFAULT_POLICY): string | null {
  if (password.length < Math.max(policy.minLength, MIN_PASSWORD_LENGTH)) return `Use at least ${Math.max(policy.minLength, MIN_PASSWORD_LENGTH)} characters.`;
  if (Buffer.byteLength(password) > 1024) return "Password is too long.";
  if (policy.requireMixedCase && !(/\p{Ll}/u.test(password) && /\p{Lu}/u.test(password))) return "Use both capital and small letters.";
  if (policy.requireDigit && !/\d/.test(password)) return "Include at least one digit.";
  if (policy.requireSymbol && !/[^\p{L}\p{N}\s]/u.test(password)) return "Include at least one symbol, such as ! or #.";
  return null;
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt, N, R, P);
  return ["scrypt", N, R, P, salt.toString("base64"), key.toString("base64")].join("$");
}

export async function verifyPassword(password: string, stored: string | null): Promise<boolean> {
  // Always do the same work, even for unknown users, so response time does not reveal who has an account.
  const hash = stored ?? (await dummyHash());
  const [scheme, n, r, p, salt, key] = hash.split("$");
  if (scheme !== "scrypt" || !n || !r || !p || !salt || !key) return false;
  const expected = Buffer.from(key, "base64");
  const actual = await derive(password, Buffer.from(salt, "base64"), Number(n), Number(r), Number(p));
  return timingSafeEqual(actual, expected) && stored !== null;
}

let dummy: Promise<string> | undefined;
const dummyHash = () => (dummy ??= hashPassword("meloo-dummy-password-for-timing"));
