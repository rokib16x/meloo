import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createParty, updateParty } from "../modules/contacts/service";
import { conditionHolds, deleteRule, listRules, saveRule } from "../src/platform/automation/service";
import { UserError } from "../src/platform/errors";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { myActivities, timeline } from "../src/platform/records/chatter";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser } from "./helpers";

let boss: Ctx, clerk: Ctx;
beforeAll(async () => {
  await freshDb();
  const t = await newTenant("auto");
  await installModules(t, catalogue, ["contacts"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  await setUserRoles(boss, boss.userId, ["Owner", "Contacts Manager"].map((n) => roles.find((r) => r.name === n)!.id));
  clerk = await newUser(t, "clerk");
  await setUserRoles(boss, clerk.userId, [roles.find((r) => r.name === "Contacts Manager")!.id]);
});
afterAll(closePools);

describe("conditions", () => {
  const row = { city: "Dhaka", credit: "1500.00", note: null, name: "Star Kebab" };
  it("compare text, numbers and emptiness", () => {
    expect(conditionHolds({ field: "city", op: "eq", value: "Dhaka" }, row, [])).toBe(true);
    expect(conditionHolds({ field: "city", op: "ne", value: "Dhaka" }, row, [])).toBe(false);
    expect(conditionHolds({ field: "credit", op: "gt", value: "999" }, row, [])).toBe(true);
    expect(conditionHolds({ field: "credit", op: "lt", value: "999" }, row, [])).toBe(false);
    expect(conditionHolds({ field: "name", op: "contains", value: "kebab" }, row, [])).toBe(true);
    expect(conditionHolds({ field: "note", op: "empty" }, row, [])).toBe(true);
    expect(conditionHolds({ field: "city", op: "set" }, row, [])).toBe(true);
    expect(conditionHolds({ field: "city", op: "changed" }, row, ["city"])).toBe(true);
    expect(conditionHolds({ field: "city", op: "changed" }, row, ["name"])).toBe(false);
  });
});

describe("automation rules", () => {
  it("plan an activity for the person who made the record, filling in its fields", async () => {
    await saveRule(boss, catalogue, { name: "Welcome call", entity: "contacts.party", trigger: "created", conditions: [{ field: "is_customer", op: "eq", value: "true" }], action: "activity", kind: "call", summary: "Call {name} in {city}", dueDays: 2 });
    const p = await createParty(boss, { name: "Star Kebab", isCustomer: true, city: "Dhaka" });
    await createParty(boss, { name: "Only Supplier", isSupplier: true });
    const mine = await myActivities(boss, catalogue);
    const a = mine.filter((x) => x.summary.startsWith("Call "));
    expect(a).toHaveLength(1);
    expect(a[0]).toMatchObject({ summary: "Call Star Kebab in Dhaka", kind: "call", record_id: p.id });
    expect((await listRules(boss))[0]).toMatchObject({ run_count: 1 });
  });

  it("assigns to a chosen person and leaves a note on a change, once per open activity", async () => {
    await saveRule(boss, catalogue, { name: "Check new city", entity: "contacts.party", trigger: "updated", conditions: [{ field: "city", op: "changed" }], action: "activity", summary: "Confirm the new address of {name}", assigneeMode: "user", assigneeUserId: clerk.userId });
    await saveRule(boss, catalogue, { name: "Log move", entity: "contacts.party", trigger: "updated", conditions: [{ field: "city", op: "eq", value: "Chattogram" }], action: "note", summary: "Moved to {city}" });
    const p = await createParty(boss, { name: "Burger Barn", isCustomer: true, city: "Dhaka" });
    await updateParty(boss, p.id, { name: "Burger Barn", city: "Chattogram" });
    await updateParty(boss, p.id, { name: "Burger Barn", city: "Chattogram", phone: "+8801700000000" });
    const todo = (await myActivities(clerk, catalogue)).filter((x) => x.summary.startsWith("Confirm"));
    expect(todo).toHaveLength(1);
    expect(todo[0]!.record_id).toBe(p.id);
    const notes = (await timeline(boss, catalogue, "contacts.party", p.id)).filter((x) => x.kind === "note");
    expect(notes.length).toBeGreaterThanOrEqual(1);
    expect(notes[0]!.text).toBe("Moved to Chattogram");
  });

  it("stay quiet when switched off, and can be deleted", async () => {
    const first = (await listRules(boss)).find((r) => r.name === "Welcome call");
    await saveRule(boss, catalogue, { id: first!.id, name: first!.name, entity: first!.entity, trigger: first!.trigger, conditions: first!.conditions, action: first!.action, kind: first!.kind, summary: first!.summary, dueDays: first!.due_days, isActive: false });
    const before = (await myActivities(boss, catalogue)).length;
    await createParty(boss, { name: "Third Customer", isCustomer: true });
    expect((await myActivities(boss, catalogue)).length).toBe(before);
    for (const r of await listRules(boss)) await deleteRule(boss, r.id);
    expect(await listRules(boss)).toHaveLength(0);
  });

  it("refuse unknown fields, missing text and people who are not administrators", async () => {
    await expect(saveRule(boss, catalogue, { name: "x", entity: "contacts.party", trigger: "created", conditions: [{ field: "nope", op: "set" }], action: "note", summary: "hi" })).rejects.toBeInstanceOf(UserError);
    await expect(saveRule(boss, catalogue, { name: "x", entity: "contacts.party", trigger: "created", action: "note", summary: "  " })).rejects.toBeInstanceOf(UserError);
    await expect(saveRule(boss, catalogue, { name: "x", entity: "nothing.here", trigger: "created", action: "note", summary: "hi" })).rejects.toBeInstanceOf(UserError);
    await expect(saveRule(clerk, catalogue, { name: "x", entity: "contacts.party", trigger: "created", action: "note", summary: "hi" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(listRules(clerk)).rejects.toBeInstanceOf(ForbiddenError);
  });
});
