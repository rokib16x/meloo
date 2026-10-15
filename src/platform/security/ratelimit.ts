import { createHash } from "node:crypto";
import { appPool } from "../db/pool";

export interface Limit {
  /** Attempts allowed per window. */
  limit: number;
  windowSec: number;
}
export interface Verdict {
  ok: boolean;
  /** When not ok: seconds until the window resets. */
  retryAfterSec: number;
}

/** Keys hold hashes, never raw addresses or emails, so the table leaks nothing if it is read. */
export const rateKey = (...parts: string[]): string => parts[0] + ":" + createHash("sha256").update(parts.slice(1).join("\u0000").toLowerCase()).digest("hex").slice(0, 32);

/**
 * Count one attempt against a key and say whether it is allowed. Fixed windows, kept in Postgres so every server
 * process shares the count (no Redis to run). The attempt is counted even when refused, so hammering doesn't help.
 */
export async function rateLimit(key: string, { limit, windowSec }: Limit): Promise<Verdict> {
  const r = await appPool().query(
    `INSERT INTO rate_limit (key, window_start, hits) VALUES ($1, now(), 1)
     ON CONFLICT (key) DO UPDATE SET
       window_start = CASE WHEN rate_limit.window_start < now() - make_interval(secs => $2) THEN now() ELSE rate_limit.window_start END,
       hits = CASE WHEN rate_limit.window_start < now() - make_interval(secs => $2) THEN 1 ELSE rate_limit.hits + 1 END
     RETURNING hits, GREATEST(0, ceil(extract(epoch FROM (window_start + make_interval(secs => $2) - now()))))::int AS retry`,
    [key, windowSec],
  );
  const { hits, retry } = r.rows[0] as { hits: number; retry: number };
  if (Math.random() < 0.01) void appPool().query("DELETE FROM rate_limit WHERE window_start < now() - interval '2 days'").catch(() => undefined);
  return { ok: hits <= limit, retryAfterSec: retry };
}

/** Forget a key (after a successful sign-in the account's failures no longer count). */
export async function rateReset(key: string): Promise<void> {
  await appPool().query("DELETE FROM rate_limit WHERE key = $1", [key]);
}

export const minutes = (sec: number): string => {
  const m = Math.max(1, Math.ceil(sec / 60));
  return m === 1 ? "a minute" : `${m} minutes`;
};

// ---- sign-in: one limit per address and one per account, so neither a single machine nor a distributed guess gets far.
export const LOGIN_PER_ADDRESS: Limit = { limit: 30, windowSec: 10 * 60 };
export const LOGIN_PER_ACCOUNT: Limit = { limit: 10, windowSec: 15 * 60 };

export async function checkLoginRate(address: string, company: string, email: string): Promise<Verdict> {
  const byAddress = await rateLimit(rateKey("login-ip", address), LOGIN_PER_ADDRESS);
  const byAccount = await rateLimit(rateKey("login-acct", company, email), LOGIN_PER_ACCOUNT);
  return byAddress.ok && byAccount.ok ? { ok: true, retryAfterSec: 0 } : { ok: false, retryAfterSec: Math.max(byAddress.ok ? 0 : byAddress.retryAfterSec, byAccount.ok ? 0 : byAccount.retryAfterSec) };
}

export const clearLoginRate = (company: string, email: string): Promise<void> => rateReset(rateKey("login-acct", company, email));
