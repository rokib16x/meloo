import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { changeOwnPassword, login, resolveSession } from "../src/platform/auth/session";
import {
  createRole, createUser, deleteRole, IdentityError, listGroups, listRoles, listUsers,
  resetUserPassword, setUserRoles, updateRole, updateUser,
} from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { ForbiddenError, can, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withAdmin, withTenant } from "./helpers";

const PW = "temporary password 1";
let t: string, slug: string;
let owner: Ctx, member: Ctx;
let ownerRoleId: string, memberRoleId: string;

const roleId = async (name: string) => (await listRoles(owner)).find((r) => r.name === name)!.id;

beforeAll(async () => {
  await freshDb();
  t = await newTenant("idn");
  slug = await withAdmin(async (tx) => (await tx.query("SELECT slug FROM tenant WHERE id=$1", [t])).rows[0].slug);
  await installModules(t, catalogue, ["notes"]);
  owner = await newUser(t, "olive", "Owner");
  member = await newUser(t, "mia", "Notes Member");
  ownerRoleId = await roleId("Owner");
  memberRoleId = await roleId("Notes Member");
});
afterAll(closePools);

describe("who may administer users and roles", () => {
  it("everything needs base.security_admin", async () => {
    await expect(listUsers(member)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(listRoles(member)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(createUser(member, { email: "x@example.test", name: "X", password: PW, roleIds: [] })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(setUserRoles(member, member.userId, [ownerRoleId])).rejects.toBeInstanceOf(ForbiddenError); // no self-promotion
    await expect(createRole(member, { name: "Evil", groupIds: [] })).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("users", () => {
  it("creates a user with roles who must pick a new password at first sign-in", async () => {
    const id = await createUser(owner, { email: "New.Person@Example.test", name: "New Person", password: PW, roleIds: [memberRoleId] });
    const u = (await listUsers(owner)).find((x) => x.id === id)!;
    expect(u).toMatchObject({ email: "new.person@example.test", isActive: true, mustChangePassword: true });
    expect(u.roles.map((r) => r.name)).toEqual(["Notes Member"]);

    const s = (await login(slug, "new.person@example.test", PW))!;
    expect(s.user.mustChangePassword).toBe(true);
    expect(await changeOwnPassword(s.user, "wrong password", "a better password 22")).toBe("wrong_password");
    expect(await changeOwnPassword(s.user, PW, "short")).toMatch(/at least/);
    expect(await changeOwnPassword(s.user, PW, "a better password 22")).toBe("ok");
    expect(await resolveSession(s.token)).toBeNull(); // old sessions ended
    expect((await login(slug, "new.person@example.test", "a better password 22"))!.user.mustChangePassword).toBe(false);
  });

  it("validates input and rejects duplicates", async () => {
    await expect(createUser(owner, { email: "not-an-email", name: "A", password: PW, roleIds: [] })).rejects.toBeInstanceOf(IdentityError);
    await expect(createUser(owner, { email: "a@example.test", name: "A", password: "short", roleIds: [] })).rejects.toBeInstanceOf(IdentityError);
    await createUser(owner, { email: "dup@example.test", name: "Dup", password: PW, roleIds: [] });
    await expect(createUser(owner, { email: "DUP@example.test", name: "Dup2", password: PW, roleIds: [] })).rejects.toThrow(/already exists/);
    await expect(createUser(owner, { email: "b@example.test", name: "B", password: PW, roleIds: ["00000000-0000-0000-0000-000000000000"] })).rejects.toThrow(/no longer exists/);
  });

  it("changes roles, and permissions follow immediately", async () => {
    const u = await newUser(t, "rhea");
    expect(await withTenant(t, (tx) => can(tx, u, catalogue, "notes.note", "read"))).toBe(false);
    await setUserRoles(owner, u.userId, [memberRoleId]);
    expect(await withTenant(t, (tx) => can(tx, u, catalogue, "notes.note", "read"))).toBe(true);
    await setUserRoles(owner, u.userId, []);
    expect(await withTenant(t, (tx) => can(tx, u, catalogue, "notes.note", "read"))).toBe(false);
  });

  it("deactivating ends sessions and blocks sign-in; reactivating restores it", async () => {
    const id = await createUser(owner, { email: "temp@example.test", name: "Temp", password: PW, roleIds: [] });
    const s = (await login(slug, "temp@example.test", PW))!;
    await updateUser(owner, id, { isActive: false });
    expect(await resolveSession(s.token)).toBeNull();
    expect(await login(slug, "temp@example.test", PW)).toBeNull();
    await updateUser(owner, id, { isActive: true });
    expect(await login(slug, "temp@example.test", PW)).not.toBeNull();
  });

  it("an admin password reset forces a new password and ends sessions", async () => {
    const id = await createUser(owner, { email: "reset@example.test", name: "Reset", password: PW, roleIds: [] });
    const s = (await login(slug, "reset@example.test", PW))!;
    await resetUserPassword(owner, id, "another temporary pw");
    expect(await resolveSession(s.token)).toBeNull();
    expect((await login(slug, "reset@example.test", "another temporary pw"))!.user.mustChangePassword).toBe(true);
  });

  it("writes who did what to the audit log", async () => {
    const actions = await withTenant(t, async (tx) => (await tx.query("SELECT DISTINCT action FROM audit_log WHERE actor_id = $1", [owner.userId])).rows.map((r) => r.action));
    expect(actions).toEqual(expect.arrayContaining(["user.create", "user.set_roles", "user.deactivate", "user.password_reset"]));
  });
});

describe("last administrator guard", () => {
  it("cannot deactivate, demote or delete the last person who can manage apps and access", async () => {
    const only = await newTenant("last");
    const o = await newUser(only, "solo", "Owner");
    const ownerRole = (await listRoles(o)).find((r) => r.name === "Owner")!.id;

    await expect(updateUser(o, o.userId, { isActive: false })).rejects.toThrow(/nobody who can/);
    await expect(setUserRoles(o, o.userId, [])).rejects.toThrow(/nobody who can/);
    await expect(deleteRole(o, ownerRole)).rejects.toBeInstanceOf(IdentityError); // module roles cannot be deleted at all

    // The failed attempts changed nothing.
    expect((await listUsers(o))[0]).toMatchObject({ isActive: true });
    expect((await listUsers(o))[0]!.roles.map((r) => r.name)).toEqual(["Owner"]);

    // With a second owner, the first may step down.
    const second = await newUser(only, "duo", "Owner");
    await setUserRoles(second, o.userId, []);
    await expect(setUserRoles(second, second.userId, [])).rejects.toThrow(/nobody who can/);
  });

  it("a custom role carrying the admin groups also counts, and removing it is guarded", async () => {
    const tt = await newTenant("custom");
    const o = await newUser(tt, "ola", "Owner");
    const groups = await listGroups(o);
    const gid = (k: string) => groups.find((g) => g.key === k)!.id;
    const custom = await createRole(o, { name: "Office Manager", groupIds: [gid("base.apps_admin"), gid("base.security_admin")] });
    const pat = await newUser(tt, "pat");
    await setUserRoles(o, pat.userId, [custom]);
    await setUserRoles(pat, o.userId, []); // pat now holds the only admin rights
    await expect(deleteRole(pat, custom)).rejects.toThrow(/nobody who can/);
    await expect(updateRole(pat, custom, { groupIds: [gid("base.user")] })).rejects.toThrow(/nobody who can/);
  });
});

describe("roles", () => {
  it("lists groups of installed modules only", async () => {
    const keys = (await listGroups(owner)).map((g) => g.key);
    expect(keys).toEqual(expect.arrayContaining(["base.apps_admin", "notes.user", "notes.manager", "notes.reader"]));
  });

  it("creates, renames, re-groups and deletes a custom role", async () => {
    const groups = await listGroups(owner);
    const gid = (k: string) => groups.find((g) => g.key === k)!.id;
    const id = await createRole(owner, { name: "Reviewer", groupIds: [gid("notes.reader")] });
    await expect(createRole(owner, { name: "reviewer", groupIds: [] })).rejects.toThrow(/already exists/);

    const u = await newUser(t, "vic");
    await setUserRoles(owner, u.userId, [id]);
    expect(await withTenant(t, (tx) => can(tx, u, catalogue, "notes.note", "export"))).toBe(true);

    await updateRole(owner, id, { name: "Note Reviewer", groupIds: [gid("notes.user")] });
    const r = (await listRoles(owner)).find((x) => x.id === id)!;
    expect(r).toMatchObject({ name: "Note Reviewer", module: null, userCount: 1 });
    expect(r.groups.map((g) => g.key)).toEqual(["notes.user"]);
    expect(await withTenant(t, (tx) => can(tx, u, catalogue, "notes.note", "export"))).toBe(false);

    await deleteRole(owner, id);
    expect((await listRoles(owner)).some((x) => x.id === id)).toBe(false);
    expect(await withTenant(t, (tx) => can(tx, u, catalogue, "notes.note", "read"))).toBe(false);
  });

  it("roles shipped by an app are read-only", async () => {
    await expect(updateRole(owner, memberRoleId, { name: "Hacked" })).rejects.toThrow(/comes with an app/);
    await expect(deleteRole(owner, memberRoleId)).rejects.toThrow(/comes with an app/);
  });

  it("cannot attach groups from another tenant", async () => {
    const other = await newTenant("other");
    const oo = await newUser(other, "otto", "Owner");
    const foreign = (await listGroups(oo)).find((g) => g.key === "base.apps_admin")!.id;
    await expect(createRole(owner, { name: "Sneaky", groupIds: [foreign] })).rejects.toThrow(/no longer exists/);
  });
});
