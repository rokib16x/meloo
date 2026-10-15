import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

// RFC 6238 (time-based one-time passwords) on RFC 4226 (HOTP), HMAC-SHA1, 30-second steps: what every authenticator app does.
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export const STEP_SECONDS = 30;

export function base32Encode(buf: Buffer): string {
  let bits = 0, value = 0, out = "";
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(text: string): Buffer {
  const clean = text.toUpperCase().replace(/=+$/, "").replace(/[\s-]/g, "");
  let bits = 0, value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const i = B32.indexOf(ch);
    if (i < 0) throw new Error("Not a valid secret.");
    value = (value << 5) | i;
    bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}

export function hotp(secret: Buffer, counter: number, digits = 6): string {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const h = createHmac("sha1", secret).update(msg).digest();
  const off = h[h.length - 1]! & 15;
  const bin = ((h[off]! & 0x7f) << 24) | (h[off + 1]! << 16) | (h[off + 2]! << 8) | h[off + 3]!;
  return String(bin % 10 ** digits).padStart(digits, "0");
}

export const stepAt = (ms: number): number => Math.floor(ms / 1000 / STEP_SECONDS);

export function totp(secret: Buffer, atMs = Date.now(), digits = 6): string {
  return hotp(secret, stepAt(atMs), digits);
}

/**
 * Does this code match now, or one step either side (clocks drift)? Returns the step that matched, so the caller can refuse
 * the same step twice, or null.
 */
export function verifyTotp(secret: Buffer, code: string, atMs = Date.now(), window = 1): number | null {
  const c = code.replace(/\s/g, "");
  if (!/^\d{6}$/.test(c)) return null;
  const now = stepAt(atMs);
  let found: number | null = null;
  // Check every step in the window without stopping early, so timing doesn't say which one matched.
  for (let s = now - window; s <= now + window; s++) {
    const expected = Buffer.from(hotp(secret, s));
    if (timingSafeEqual(expected, Buffer.from(c)) && found === null) found = s;
  }
  return found;
}

export const newSecret = (): Buffer => randomBytes(20);

export function otpauthUri(secret: Buffer, account: string, issuer = "Meloo"): string {
  const label = encodeURIComponent(`${issuer}:${account}`);
  return `otpauth://totp/${label}?secret=${base32Encode(secret)}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=${STEP_SECONDS}`;
}
