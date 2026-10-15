import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { login, resolveSession, setPassword } from "../src/platform/auth/session";
import { completePasswordReset, requestPasswordReset, resetLinkValid } from "../src/platform/auth/reset";
import { deliverPending, MAX_ATTEMPTS, type Transport } from "../src/platform/mail/outbox";
import { createUser, provisionTenant } from "../src/platform/tenants";
import { catalogue, closePools, freshDb, withAdmin, withTenant } from "./helpers";

let a: string, b: string;
const PW = "correct-horse-battery";
const linkFor = async (t: string): Promise<string> => {
  const m = (await withTenant(t, (tx) => tx.query("SELECT body FROM outbox WHERE status = 'pending' ORDER BY created_at DESC LIMIT 1"))).rows[0];
  return /token=(\S+)/.exec(m.body)![1]!;
};

beforeAll(async () => {
  await freshDb();
  process.env.MELOO_BASE_URL = "https://erp.example.test/";
  a = await provisionTenant(catalogue, { name: "Acme", slug: "acme" });
  b = await provisionTenant(catalogue, { name: "Beta", slug: "beta" });
  for (const t of [a, b]) await setPassword(t, await createUser(t, { email: "ann@example.test", name: "Ann" }), PW);
});
beforeEach(async () => {
  await withAdmin(async (tx) => { await tx.query("DELETE FROM outbox"); await tx.query("DELETE FROM password_reset"); });
});
afterAll(closePools);

describe("requesting a reset", () => {
  it("queues one email with a one-hour link on the configured address", async () => {
    await requestPasswordReset("Acme", "ANN@example.test");
    const m = (await withTenant(a, (tx) => tx.query("SELECT to_email, subject, body FROM outbox"))).rows;
    expect(m).toHaveLength(1);
    expect(m[0].to_email).toBe("ann@example.test");
    expect(m[0].body).toContain("https://erp.example.test/login/reset?token=" + a + ".");
    expect(await resetLinkValid(await linkFor(a))).toBe(true);
  });

  it("says nothing different for an unknown company or email, and queues nothing", async () => {
    await expect(requestPasswordReset("nobody", "ann@example.test")).resolves.toBeUndefined();
    await expect(requestPasswordReset("acme", "ghost@example.test")).resolves.toBeUndefined();
    expect((await withTenant(a, (tx) => tx.query("SELECT 1 FROM outbox"))).rowCount).toBe(0);
  });

  it("skips inactive accounts", async () => {
    await withTenant(a, (tx) => tx.query("UPDATE app_user SET is_active = false WHERE email = 'ann@example.test'"));
    await requestPasswordReset("acme", "ann@example.test");
    expect((await withTenant(a, (tx) => tx.query("SELECT 1 FROM outbox"))).rowCount).toBe(0);
    await withTenant(a, (tx) => tx.query("UPDATE app_user SET is_active = true WHERE email = 'ann@example.test'"));
  });

  it("a newer link replaces the older one", async () => {
    await requestPasswordReset("acme", "ann@example.test");
    const first = await linkFor(a);
    await requestPasswordReset("acme", "ann@example.test");
    expect(await resetLinkValid(first)).toBe(false);
    expect(await resetLinkValid(await linkFor(a))).toBe(true);
  });
});

describe("using the link", () => {
  it("sets the new password once, ends every session and clears a lockout", async () => {
    const before = await login("acme", "ann@example.test", PW);
    expect(await resolveSession(before!.token)).not.toBeNull();
    for (let i = 0; i < 5; i++) await login("acme", "ann@example.test", "wrong-password-x");
    expect(await login("acme", "ann@example.test", PW)).toBeNull(); // locked out

    await requestPasswordReset("acme", "ann@example.test");
    const token = await linkFor(a);
    expect(await completePasswordReset(token, "a-brand-new-password")).toBe("ok");
    expect(await resolveSession(before!.token)).toBeNull();
    expect(await login("acme", "ann@example.test", "a-brand-new-password")).not.toBeNull();
    expect(await login("acme", "ann@example.test", PW)).toBeNull();
    // one use only
    expect(await completePasswordReset(token, "another-new-password")).toBe("invalid");
    await setPassword(a, (await withTenant(a, (tx) => tx.query("SELECT id FROM app_user WHERE email = 'ann@example.test'"))).rows[0].id, PW);
  });

  it("a weak password is refused and the link stays usable", async () => {
    await requestPasswordReset("acme", "ann@example.test");
    const token = await linkFor(a);
    expect(await completePasswordReset(token, "short")).toMatch(/at least 10/);
    expect(await resetLinkValid(token)).toBe(true);
  });

  it("an expired link is refused", async () => {
    await requestPasswordReset("acme", "ann@example.test");
    const token = await linkFor(a);
    await withTenant(a, (tx) => tx.query("UPDATE password_reset SET expires_at = now() - interval '1 minute'"));
    expect(await resetLinkValid(token)).toBe(false);
    expect(await completePasswordReset(token, "a-brand-new-password")).toBe("invalid");
  });

  it("a link from another company, or a forged one, does nothing", async () => {
    await requestPasswordReset("acme", "ann@example.test");
    const secret = (await linkFor(a)).split(".")[1]!;
    expect(await resetLinkValid(`${b}.${secret}`)).toBe(false);
    expect(await completePasswordReset(`${b}.${secret}`, "a-brand-new-password")).toBe("invalid");
    expect(await completePasswordReset("garbage", "a-brand-new-password")).toBe("invalid");
    expect(await resetLinkValid("")).toBe(false);
  });

  it("only a hash of the token is stored", async () => {
    await requestPasswordReset("acme", "ann@example.test");
    const secret = (await linkFor(a)).split(".")[1]!;
    const stored = (await withTenant(a, (tx) => tx.query("SELECT token_hash FROM password_reset"))).rows[0].token_hash as string;
    expect(stored).not.toContain(secret);
  });
});

describe("the outbox", () => {
  beforeEach(async () => { await requestPasswordReset("acme", "ann@example.test"); });

  it("holds mail when there is no mail server, losing nothing", async () => {
    expect(await deliverPending(a, null)).toEqual({ sent: 0, failed: 0, waiting: 1 });
  });

  it("sends through a transport and marks the message sent", async () => {
    const got: string[] = [];
    const t: Transport = async (m) => { got.push(m.to); };
    expect(await deliverPending(a, t)).toEqual({ sent: 1, failed: 0, waiting: 0 });
    expect(got).toEqual(["ann@example.test"]);
    expect((await withTenant(a, (tx) => tx.query("SELECT status, sent_at FROM outbox"))).rows[0].status).toBe("sent");
  });

  it("retries a failing message, then gives up with the reason", async () => {
    const t: Transport = async () => { throw new Error("connection refused"); };
    for (let i = 0; i < MAX_ATTEMPTS - 1; i++) expect((await deliverPending(a, t)).waiting).toBe(1);
    const last = await deliverPending(a, t);
    expect(last).toMatchObject({ failed: 1, waiting: 0 });
    const m = (await withTenant(a, (tx) => tx.query("SELECT status, attempts, last_error FROM outbox"))).rows[0];
    expect(m).toMatchObject({ status: "failed", attempts: MAX_ATTEMPTS, last_error: "connection refused" });
  });

  it("one company's mail is invisible to another", async () => {
    expect((await withTenant(b, (tx) => tx.query("SELECT 1 FROM outbox"))).rowCount).toBe(0);
  });
});
