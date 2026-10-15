import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { checkPasswordPolicy, hashPassword, verifyPassword } from "../src/platform/auth/password";
import { LOCKOUT_MS, login, logout, MAX_FAILED_LOGINS, resolveSession, setPassword } from "../src/platform/auth/session";
import { disableModule, installModules, uninstallModule } from "../src/platform/modules/installer";
import { ForbiddenError } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withAdmin, withTenant } from "./helpers";

const PW = "correct horse battery";
let slug: string, tenantId: string;

async function tenantWithUser(label: string, role?: string) {
  const id = await newTenant(label);
  const s = await withAdmin(async (tx) => (await tx.query("SELECT slug FROM tenant WHERE id=$1", [id])).rows[0].slug as string);
  const u = await newUser(id, "sam", role);
  await setPassword(id, u.userId, PW);
  const email = await withTenant(id, async (tx) => (await tx.query("SELECT email FROM app_user WHERE id=$1", [u.userId])).rows[0].email as string);
  return { tenantId: id, slug: s, ctx: u, email };
}

beforeAll(freshDb);
afterAll(closePools);

describe("passwords", () => {
  it("hashes with a random salt and verifies", async () => {
    const a = await hashPassword(PW);
    const b = await hashPassword(PW);
    expect(a).not.toEqual(b);
    expect(a.startsWith("scrypt$")).toBe(true);
    expect(await verifyPassword(PW, a)).toBe(true);
    expect(await verifyPassword("wrong password!", a)).toBe(false);
  });

  it("never verifies against a missing hash", async () => {
    expect(await verifyPassword(PW, null)).toBe(false);
  });

  it("enforces a minimum length", () => {
    expect(checkPasswordPolicy("short")).toMatch(/at least/);
    expect(checkPasswordPolicy(PW)).toBeNull();
  });
});

describe("login and sessions", () => {
  it("opens a session that resolves to the user, and logout ends it", async () => {
    const t = await tenantWithUser("auth");
    const r = await login(t.slug, t.email.toUpperCase(), PW); // email is case-insensitive
    expect(r).not.toBeNull();
    expect(await resolveSession(r!.token)).toMatchObject({ tenantId: t.tenantId, userId: t.ctx.userId, email: t.email });
    await logout(r!.token);
    expect(await resolveSession(r!.token)).toBeNull();
  });

  it("stores only a hash of the session token", async () => {
    const t = await tenantWithUser("hash");
    const r = (await login(t.slug, t.email, PW))!;
    const secret = r.token.split(".")[1]!;
    const rows = await withTenant(t.tenantId, async (tx) => (await tx.query("SELECT token_hash FROM session")).rows);
    expect(rows).toHaveLength(1);
    expect(rows[0].token_hash).not.toContain(secret);
  });

  it("all failures look the same: wrong password, unknown user, unknown company", async () => {
    const t = await tenantWithUser("same");
    expect(await login(t.slug, t.email, "nope nope nope")).toBeNull();
    expect(await login(t.slug, "ghost@example.test", PW)).toBeNull();
    expect(await login("no-such-company", t.email, PW)).toBeNull();
  });

  it("a token cannot be replayed against another tenant", async () => {
    const a = await tenantWithUser("ta");
    const b = await tenantWithUser("tb");
    const r = (await login(a.slug, a.email, PW))!;
    const secret = r.token.split(".")[1];
    expect(await resolveSession(`${b.tenantId}.${secret}`)).toBeNull();
    expect(await resolveSession("garbage")).toBeNull();
    expect(await resolveSession(`not-a-uuid.${secret}`)).toBeNull();
    expect(await resolveSession(undefined)).toBeNull();
  });

  it("expired sessions are rejected", async () => {
    const t = await tenantWithUser("exp");
    const r = (await login(t.slug, t.email, PW))!;
    await withAdmin((tx) => tx.query("UPDATE session SET expires_at = now() - interval '1 minute' WHERE tenant_id = $1", [t.tenantId]));
    expect(await resolveSession(r.token)).toBeNull();
  });

  it("inactive users cannot sign in and their sessions stop working", async () => {
    const t = await tenantWithUser("inactive");
    const r = (await login(t.slug, t.email, PW))!;
    await withAdmin((tx) => tx.query("UPDATE app_user SET is_active = false WHERE id = $1", [t.ctx.userId]));
    expect(await resolveSession(r.token)).toBeNull();
    expect(await login(t.slug, t.email, PW)).toBeNull();
  });

  it("changing the password ends existing sessions", async () => {
    const t = await tenantWithUser("chpw");
    const r = (await login(t.slug, t.email, PW))!;
    await setPassword(t.tenantId, t.ctx.userId, "a brand new password");
    expect(await resolveSession(r.token)).toBeNull();
    expect(await login(t.slug, t.email, PW)).toBeNull();
    expect(await login(t.slug, t.email, "a brand new password")).not.toBeNull();
  });
});

describe("lockout", () => {
  it(`locks the account after ${MAX_FAILED_LOGINS} failures, even for the right password, until the lock expires`, async () => {
    const t = await tenantWithUser("lock");
    for (let i = 0; i < MAX_FAILED_LOGINS; i++) expect(await login(t.slug, t.email, "wrong wrong wrong")).toBeNull();
    expect(await login(t.slug, t.email, PW)).toBeNull();

    const locked = await withTenant(t.tenantId, async (tx) => (await tx.query("SELECT locked_until FROM app_user WHERE id=$1", [t.ctx.userId])).rows[0].locked_until as Date);
    expect(locked.getTime() - Date.now()).toBeGreaterThan(LOCKOUT_MS - 60_000);

    await withAdmin((tx) => tx.query("UPDATE app_user SET locked_until = now() - interval '1 second' WHERE id = $1", [t.ctx.userId]));
    expect(await login(t.slug, t.email, PW)).not.toBeNull();
  });

  it("a successful login resets the failure counter", async () => {
    const t = await tenantWithUser("reset");
    await login(t.slug, t.email, "wrong wrong wrong");
    await login(t.slug, t.email, "wrong wrong wrong");
    await login(t.slug, t.email, PW);
    const n = await withTenant(t.tenantId, async (tx) => (await tx.query("SELECT failed_logins FROM app_user WHERE id=$1", [t.ctx.userId])).rows[0].failed_logins);
    expect(n).toBe(0);
  });
});

describe("who may manage apps", () => {
  it("only holders of base.apps_admin can install, disable or uninstall", async () => {
    const t = await newTenant("gate");
    const nobody = await newUser(t, "nia");
    const owner = await newUser(t, "olga", "Owner");

    await expect(installModules(t, catalogue, ["notes"], nobody.userId)).rejects.toBeInstanceOf(ForbiddenError);
    await installModules(t, catalogue, ["notes"], owner.userId);
    const member = await newUser(t, "mia", "Notes Member"); // the role exists once Notes is installed

    await expect(installModules(t, catalogue, ["notes_tags"], member.userId)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(disableModule(t, catalogue, "notes", member.userId)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(uninstallModule(t, catalogue, "notes", member.userId)).rejects.toBeInstanceOf(ForbiddenError);

    await disableModule(t, catalogue, "notes", owner.userId);
    await uninstallModule(t, catalogue, "notes", owner.userId);
  });

  it("records who did it in the audit log", async () => {
    const t = await newTenant("who");
    const owner = await newUser(t, "ola", "Owner");
    await installModules(t, catalogue, ["notes"], owner.userId);
    const rows = await withTenant(t, async (tx) => (await tx.query("SELECT actor_id FROM audit_log WHERE action = 'module.install' AND entity_id = 'notes'")).rows);
    expect(rows).toEqual([{ actor_id: owner.userId }]);
  });
});
