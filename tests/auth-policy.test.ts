import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { checkPasswordPolicy } from "../src/platform/auth/password";
import { getPolicy, setPolicy } from "../src/platform/auth/policy";
import { changeOwnPassword, login, resolveSession, setPassword } from "../src/platform/auth/session";
import { IdentityError, createUser, resetUserPassword } from "../src/platform/identity/admin";
import { ForbiddenError } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withAdmin, withTenant } from "./helpers";

const PW = "correct horse battery";
let tenantId: string, slug: string;
let boss: { tenantId: string; userId: string }, sam: { tenantId: string; userId: string }, email: string;

beforeAll(async () => {
  await freshDb();
  tenantId = await newTenant("policy");
  slug = await withAdmin(async (tx) => (await tx.query("SELECT slug FROM tenant WHERE id=$1", [tenantId])).rows[0].slug as string);
  boss = await newUser(tenantId, "boss", "Owner");
  sam = await newUser(tenantId, "sam");
  await setPassword(tenantId, sam.userId, PW);
  email = await withTenant(tenantId, async (tx) => (await tx.query("SELECT email FROM app_user WHERE id=$1", [sam.userId])).rows[0].email as string);
  void catalogue;
});
afterAll(closePools);

describe("password rules", () => {
  it("can be stricter than the baseline in each way, never weaker", () => {
    const strict = { minLength: 12, requireMixedCase: true, requireDigit: true, requireSymbol: true };
    expect(checkPasswordPolicy("short1!Aaaa", strict)).toMatch(/at least 12/);
    expect(checkPasswordPolicy("alllowercase1!", strict)).toMatch(/capital and small/);
    expect(checkPasswordPolicy("NoDigitsHere!!", strict)).toMatch(/digit/);
    expect(checkPasswordPolicy("NoSymbols12345", strict)).toMatch(/symbol/);
    expect(checkPasswordPolicy("GoodOne1234!x", strict)).toBeNull();
    expect(checkPasswordPolicy("short", { minLength: 4, requireMixedCase: false, requireDigit: false, requireSymbol: false })).toMatch(/at least 10/);
  });

  it("apply to every way of setting a password once the company sets a policy", async () => {
    expect(await getPolicy(boss)).toMatchObject({ minLength: 10, requireDigit: false, idleMinutes: null });
    await setPolicy(boss, { minLength: 12, requireMixedCase: true, requireDigit: true, requireSymbol: false, idleMinutes: null });
    expect(await changeOwnPassword({ ...sam, name: "sam", email, mustChangePassword: false }, PW, "alllowercase-password")).toMatch(/capital and small/);
    expect(await changeOwnPassword({ ...sam, name: "sam", email, mustChangePassword: false }, PW, "Capitals-but-no-digit")).toMatch(/digit/);
    await expect(resetUserPassword(boss, sam.userId, "alllowercasepassword1")).rejects.toThrow(IdentityError);
    await expect(createUser(boss, { email: "new@example.test", name: "New", password: "alllowercasepassword1", roleIds: [] })).rejects.toThrow(/capital and small/);
    expect(await changeOwnPassword({ ...sam, name: "sam", email, mustChangePassword: false }, PW, "Better-Passw0rd-now")).toBe("ok");
  });

  it("refuse a policy weaker than the baseline and people who are not administrators", async () => {
    await expect(setPolicy(boss, { minLength: 6, requireMixedCase: false, requireDigit: false, requireSymbol: false, idleMinutes: null })).rejects.toThrow(/at least 10/);
    await expect(setPolicy(boss, { minLength: 10, requireMixedCase: false, requireDigit: false, requireSymbol: false, idleMinutes: 2 })).rejects.toThrow(/5 minutes/);
    await expect(setPolicy(sam, { minLength: 10, requireMixedCase: false, requireDigit: false, requireSymbol: false, idleMinutes: null })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(getPolicy(sam)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("signing out after idle time", () => {
  it("ends a session that has not been used for longer than the limit, and keeps one in use", async () => {
    await setPolicy(boss, { minLength: 10, requireMixedCase: false, requireDigit: false, requireSymbol: false, idleMinutes: 30 });
    const r = await login(slug, email, "Better-Passw0rd-now");
    expect(r).not.toBeNull();
    expect(await resolveSession(r!.token)).not.toBeNull();
    await withTenant(tenantId, (tx) => tx.query("UPDATE session SET last_seen_at = now() - interval '20 minutes' WHERE user_id = $1", [sam.userId]));
    expect(await resolveSession(r!.token)).not.toBeNull(); // 20 < 30, and use refreshes it
    const seen = await withTenant(tenantId, async (tx) => (await tx.query("SELECT last_seen_at > now() - interval '1 minute' AS fresh FROM session WHERE user_id = $1", [sam.userId])).rows[0].fresh);
    expect(seen).toBe(true);
    await withTenant(tenantId, (tx) => tx.query("UPDATE session SET last_seen_at = now() - interval '45 minutes' WHERE user_id = $1", [sam.userId]));
    expect(await resolveSession(r!.token)).toBeNull();
  });

  it("does not limit idle time when the policy has none", async () => {
    await setPolicy(boss, { minLength: 10, requireMixedCase: false, requireDigit: false, requireSymbol: false, idleMinutes: null });
    const r = await login(slug, email, "Better-Passw0rd-now");
    await withTenant(tenantId, (tx) => tx.query("UPDATE session SET last_seen_at = now() - interval '5 days' WHERE user_id = $1", [sam.userId]));
    expect(await resolveSession(r!.token)).not.toBeNull();
  });
});
