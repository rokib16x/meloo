import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { checkLoginRate, clearLoginRate, LOGIN_PER_ACCOUNT, rateKey, rateLimit, rateReset } from "../src/platform/security/ratelimit";
import { appPool } from "../src/platform/db/pool";
import { closePools, freshDb } from "./helpers";

beforeAll(freshDb);
afterAll(closePools);

const uniq = () => `t-${Math.random().toString(36).slice(2)}`;

describe("rate limiting", () => {
  it("allows up to the limit, then refuses with a wait time, and keys are independent", async () => {
    const a = uniq(), b = uniq();
    for (let i = 0; i < 3; i++) expect((await rateLimit(a, { limit: 3, windowSec: 60 })).ok).toBe(true);
    const over = await rateLimit(a, { limit: 3, windowSec: 60 });
    expect(over.ok).toBe(false);
    expect(over.retryAfterSec).toBeGreaterThan(0);
    expect(over.retryAfterSec).toBeLessThanOrEqual(60);
    expect((await rateLimit(b, { limit: 3, windowSec: 60 })).ok).toBe(true);
  });

  it("starts a fresh window once the old one has passed", async () => {
    const k = uniq();
    await rateLimit(k, { limit: 1, windowSec: 1 });
    expect((await rateLimit(k, { limit: 1, windowSec: 1 })).ok).toBe(false);
    await new Promise((r) => setTimeout(r, 1200));
    expect((await rateLimit(k, { limit: 1, windowSec: 1 })).ok).toBe(true);
  });

  it("counts refused attempts too, so hammering never helps", async () => {
    const k = uniq();
    for (let i = 0; i < 5; i++) await rateLimit(k, { limit: 2, windowSec: 60 });
    const hits = (await appPool().query("SELECT hits FROM rate_limit WHERE key = $1", [k])).rows[0].hits;
    expect(hits).toBe(5);
  });

  it("can be reset", async () => {
    const k = uniq();
    await rateLimit(k, { limit: 1, windowSec: 60 });
    await rateLimit(k, { limit: 1, windowSec: 60 });
    await rateReset(k);
    expect((await rateLimit(k, { limit: 1, windowSec: 60 })).ok).toBe(true);
  });

  it("keys hold hashes, not the address or the email", async () => {
    expect(rateKey("login-acct", "Acme", "Ann@Example.com")).toBe(rateKey("login-acct", "acme", "ann@example.com"));
    expect(rateKey("login-acct", "acme", "ann@example.com")).not.toContain("ann");
  });
});

describe("sign-in limits", () => {
  it("a guessing run against one account is stopped, even for an account that doesn't exist", async () => {
    const who = uniq() + "@example.test";
    const verdicts = [];
    for (let i = 0; i < LOGIN_PER_ACCOUNT.limit + 2; i++) verdicts.push((await checkLoginRate(`addr-${i}`, "acme", who)).ok);
    expect(verdicts.slice(0, LOGIN_PER_ACCOUNT.limit).every(Boolean)).toBe(true);
    expect(verdicts.slice(LOGIN_PER_ACCOUNT.limit)).toEqual([false, false]);
    await clearLoginRate("acme", who);
    expect((await checkLoginRate("addr-x", "acme", who)).ok).toBe(true);
  });

  it("one address trying many accounts is stopped too", async () => {
    const addr = uniq();
    let refused = 0;
    for (let i = 0; i < 35; i++) if (!(await checkLoginRate(addr, "acme", `u${i}-${addr}@example.test`)).ok) refused++;
    expect(refused).toBe(5);
  });
});
