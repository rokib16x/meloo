import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { assertRowAccess, can, ForbiddenError, selectScoped, visibleMenus, type Ctx } from "../src/platform/security/authorize";
import { disableModule, installModules } from "../src/platform/modules/installer";
import { addNote, catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let t: string;
let alice: Ctx, bob: Ctx, carol: Ctx, dave: Ctx, erin: Ctx, owner: Ctx;
let aliceNote: string, bobNote: string;

const as = <T>(c: Ctx, fn: Parameters<typeof withTenant<T>>[1]) => withTenant(c.tenantId, fn);
const allowed = (c: Ctx, entity: string, action: string) => as(c, (tx) => can(tx, c, catalogue, entity, action));

beforeAll(async () => {
  await freshDb();
  t = await newTenant("perm");
  await installModules(t, catalogue, ["notes_tags"]);
  alice = await newUser(t, "alice", "Notes Member");
  bob = await newUser(t, "bob", "Notes Member");
  carol = await newUser(t, "carol", "Notes Manager");
  dave = await newUser(t, "dave", "Notes Auditor");
  erin = await newUser(t, "erin"); // no role
  owner = await newUser(t, "olive", "Owner");
  aliceNote = await addNote(alice, "alice note");
  bobNote = await addNote(bob, "bob note");
});
afterAll(closePools);

describe("object access (ACL), deny by default", () => {
  it("matrix for the three Notes roles plus a user with no role", async () => {
    const actions = ["read", "write", "create", "delete", "export", "archive"];
    const matrix: Record<string, boolean[]> = {};
    for (const [name, ctx] of Object.entries({ alice, carol, dave, erin })) {
      matrix[name] = await Promise.all(actions.map((a) => allowed(ctx, "notes.note", a)));
    }
    expect(matrix).toEqual({
      //        read   write  create delete export archive
      alice: [true, true, true, true, false, false],
      carol: [true, true, true, true, true, true],
      dave: [true, false, false, false, true, false],
      erin: [false, false, false, false, false, false],
    });
  });

  it("unknown entities and actions are denied", async () => {
    expect(await allowed(carol, "notes.ghost", "read")).toBe(false);
    expect(await allowed(carol, "notes.note", "teleport")).toBe(false);
  });
});

describe("record rules (which rows)", () => {
  const titles = async (c: Ctx) => (await as(c, (tx) => selectScoped<{ title: string }>(tx, c, catalogue, "notes.note"))).map((r) => r.title).sort();

  it("members see only their own notes", async () => {
    expect(await titles(alice)).toEqual(["alice note"]);
    expect(await titles(bob)).toEqual(["bob note"]);
  });

  it("managers (inherit the member rule, add an all-rows rule) and auditors see everything", async () => {
    expect(await titles(carol)).toEqual(["alice note", "bob note"]);
    expect(await titles(dave)).toEqual(["alice note", "bob note"]);
  });

  it("a user without a role cannot list at all", async () => {
    await expect(titles(erin)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("row-level write checks follow the same rules", async () => {
    await as(alice, (tx) => assertRowAccess(tx, alice, catalogue, "notes.note", "write", aliceNote));
    await expect(as(alice, (tx) => assertRowAccess(tx, alice, catalogue, "notes.note", "write", bobNote))).rejects.toBeInstanceOf(ForbiddenError);
    await as(carol, (tx) => assertRowAccess(tx, carol, catalogue, "notes.note", "delete", bobNote));
    await expect(as(dave, (tx) => assertRowAccess(tx, dave, catalogue, "notes.note", "write", aliceNote))).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("menus (what you can see)", () => {
  const menus = async (c: Ctx) => (await as(c, (tx) => visibleMenus(tx, c))).map((m) => m.key);

  it("follow the user's groups", async () => {
    expect(await menus(alice)).toEqual(["notes.root", "notes_digest.root"]);
    expect(await menus(dave)).toEqual(["notes.root"]);
    expect(await menus(erin)).toEqual([]);
    expect(await menus(owner)).toEqual(["base.apps", "base.settings"]);
  });
});

describe("module gate (is the feature installed at all)", () => {
  it("disabling a module revokes access and hides menus; enabling restores it", async () => {
    await disableModule(t, catalogue, "notes");
    expect(await allowed(carol, "notes.note", "read")).toBe(false);
    expect((await as(alice, (tx) => visibleMenus(tx, alice))).map((m) => m.key)).toEqual([]);
    await installModules(t, catalogue, ["notes"]);
    expect(await allowed(carol, "notes.note", "read")).toBe(true);
    // The data was never touched.
    expect(await as(carol, (tx) => selectScoped(tx, carol, catalogue, "notes.note"))).toHaveLength(2);
  });
});
