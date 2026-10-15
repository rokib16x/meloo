import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * The server's secret key. Production must set MELOO_SECRET_KEY (any long random string); a missing key there is a startup
 * error, not a silent weak default. Development uses a fixed key so local data keeps working.
 */
function key(): Buffer {
  const k = process.env.MELOO_SECRET_KEY;
  if (!k) {
    if (process.env.NODE_ENV === "production") throw new Error("Set MELOO_SECRET_KEY to a long random string (for example `openssl rand -base64 32`).");
    return createHash("sha256").update("meloo-development-key-not-for-production").digest();
  }
  return createHash("sha256").update(k).digest();
}

/** AES-256-GCM: a stolen database dump holds only ciphertext. Format: iv.tag.data (base64url). */
export function encryptSecret(plain: Buffer): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([c.update(plain), c.final()]);
  return [iv, c.getAuthTag(), data].map((b) => b.toString("base64url")).join(".");
}

export function decryptSecret(stored: string): Buffer {
  const [iv, tag, data] = stored.split(".").map((p) => Buffer.from(p ?? "", "base64url"));
  const d = createDecipheriv("aes-256-gcm", key(), iv!);
  d.setAuthTag(tag!);
  return Buffer.concat([d.update(data!), d.final()]);
}

/** A short-lived signed value, for steps that happen between requests without a session (the "now enter your code" step). */
export function sign(payload: string, ttlMs: number): string {
  const exp = Date.now() + ttlMs;
  const body = `${payload}.${exp}`;
  return `${body}.${createHmac("sha256", key()).update(body).digest("base64url")}`;
}

export function unsign(token: string): string | null {
  const i = token.lastIndexOf(".");
  if (i < 0) return null;
  const body = token.slice(0, i);
  const mac = Buffer.from(token.slice(i + 1), "base64url");
  const want = createHmac("sha256", key()).update(body).digest();
  if (mac.length !== want.length || !timingSafeEqual(mac, want)) return null;
  const j = body.lastIndexOf(".");
  if (j < 0 || Number(body.slice(j + 1)) < Date.now()) return null;
  return body.slice(0, j);
}
