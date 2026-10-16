import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createParty, updateParty } from "../modules/contacts/service";
import { conditionHolds, deleteRule, listRules, saveRule } from "../src/platform/automation/service";
import { UserError } from "../src/platform/errors";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { myActivities, timeline } from "../src/platform/records/chatter";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { createWebhook } from "../src/platform/webhooks";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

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

describe("rules that set a field, send an email or notify a webhook", () => {
  const clear = async () => { for (const r of await listRules(boss)) await deleteRule(boss, r.id); };

  it("set a field on the record that matched, once, without starting itself again", async () => {
    await clear();
    await saveRule(boss, catalogue, { name: "Default city", entity: "contacts.party", trigger: "created", conditions: [{ field: "city", op: "empty" }], action: "set_field", summary: "", setField: "city", setValue: "Dhaka" });
    const p = await createParty(boss, { name: "No City Ltd", isCustomer: true });
    const row = await withTenant(boss.tenantId, async (tx) => (await tx.query("SELECT city FROM party WHERE id = $1", [p.id])).rows[0]);
    expect(row.city).toBe("Dhaka");
    expect((await listRules(boss))[0]).toMatchObject({ action: "set_field", set_field: "city", run_count: 1 });
  });

  it("leave the change alone when the value cannot be stored", async () => {
    await clear();
    await saveRule(boss, catalogue, { name: "Bad value", entity: "contacts.party", trigger: "created", action: "set_field", summary: "", setField: "is_customer", setValue: "maybe" });
    const p = await createParty(boss, { name: "Still Saved", isSupplier: true });
    expect((await withTenant(boss.tenantId, async (tx) => (await tx.query("SELECT name FROM party WHERE id = $1", [p.id])).rows[0])).name).toBe("Still Saved");
    expect((await listRules(boss))[0]!.run_count).toBe(0);
  });

  it("refuse to set protected or unknown fields and a missing email address", async () => {
    await expect(saveRule(boss, catalogue, { name: "x", entity: "contacts.party", trigger: "created", action: "set_field", summary: "", setField: "tenant_id", setValue: "x" })).rejects.toThrow(/can't be set/);
    await expect(saveRule(boss, catalogue, { name: "x", entity: "contacts.party", trigger: "created", action: "set_field", summary: "", setField: "nope", setValue: "x" })).rejects.toThrow(/isn't a field/);
    await expect(saveRule(boss, catalogue, { name: "x", entity: "contacts.party", trigger: "created", action: "email", summary: "hi", target: " " })).rejects.toThrow(/who the email goes to/);
  });

  it("queue an email to an address built from the record, skipping records without one", async () => {
    await clear();
    await saveRule(boss, catalogue, { name: "Welcome email", entity: "contacts.party", trigger: "created", action: "email", summary: "Hello {name}, welcome.", target: "{email}", subject: "Welcome, {name}" });
    await createParty(boss, { name: "Mailable", isCustomer: true, email: "mailable@example.test" });
    await createParty(boss, { name: "No Email", isCustomer: true });
    const out = await withTenant(boss.tenantId, async (tx) => (await tx.query("SELECT to_email, subject, body FROM outbox WHERE to_email = 'mailable@example.test'")).rows);
    expect(out).toEqual([{ to_email: "mailable@example.test", subject: "Welcome, Mailable", body: "Hello Mailable, welcome." }]);
    expect((await listRules(boss))[0]!.run_count).toBe(1);
  });

  it("notify a webhook with the rule's message and nothing from the record", async () => {
    await clear();
    await createWebhook(boss, { url: "https://example.com/hook", events: ["automation.fired"] });
    await saveRule(boss, catalogue, { name: "Tell the hook", entity: "contacts.party", trigger: "created", action: "webhook", summary: "New contact {name}" });
    const p = await createParty(boss, { name: "Hooked", isCustomer: true, phone: "+8801700000099" });
    const jobs = await withTenant(boss.tenantId, async (tx) => (await tx.query("SELECT payload FROM job WHERE type = 'webhook.deliver'")).rows);
    expect(jobs).toHaveLength(1);
    const body = JSON.parse(jobs[0].payload.body);
    expect(body).toMatchObject({ event: "automation.fired", data: { rule: "Tell the hook", entity: "contacts.party", recordId: p.id, trigger: "created", message: "New contact Hooked" } });
    expect(JSON.stringify(body)).not.toContain("8801700000099");
  });
});
