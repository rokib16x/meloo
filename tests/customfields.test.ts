import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createParty } from "../modules/contacts/service";
import { createField, FieldError, getValues, listFields, saveValues, slugify, updateField } from "../src/platform/customfields/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser } from "./helpers";

let t: string, other: string;
let boss: Ctx, clerk: Ctx, reader: Ctx, outsider: Ctx;
let party: string, otherParty: string;
const E = "contacts.party";

beforeAll(async () => {
  await freshDb();
  t = await newTenant("cf");
  other = await newTenant("cf-other");
  await installModules(t, catalogue, ["contacts"]);
  await installModules(other, catalogue, ["contacts"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, [id("Owner"), id("Contacts Manager")]);
  clerk = await newUser(t, "cleo");
  reader = await newUser(t, "rae");
  await setUserRoles(boss, clerk.userId, [id("Contacts Manager")]);
  await setUserRoles(boss, reader.userId, [id("Contacts Reader")]);
  outsider = await newUser(other, "olly", "Owner");
  party = (await createParty(boss, { name: "KFC", isCustomer: true })).id;
  const oroles = await listRoles(outsider);
  await setUserRoles(outsider, outsider.userId, [oroles.find((r) => r.name === "Owner")!.id, oroles.find((r) => r.name === "Contacts Manager")!.id]);
  otherParty = (await createParty(outsider, { name: "Other Co", isCustomer: true })).id;
});
afterAll(closePools);

describe("defining fields", () => {
  it("makes a key from the name", () => {
    expect(slugify("Trade licence number")).toBe("trade_licence_number");
    expect(slugify("Café déjà vu!")).toBe("cafe_deja_vu");
    expect(slugify("2nd contact")).toBe("f_2nd_contact");
  });

  it("only people who manage security can define them", async () => {
    await expect(createField(clerk, catalogue, { entity: E, label: "Licence", type: "text" })).rejects.toBeInstanceOf(ForbiddenError);
    const f = await createField(boss, catalogue, { entity: E, label: "Trade licence", type: "text", required: true, help: "From the city corporation" });
    expect(f).toMatchObject({ key: "trade_licence", type: "text", required: true });
    await expect(createField(boss, catalogue, { entity: E, label: "Trade Licence", type: "text" })).rejects.toThrow("already a field with that name");
    await expect(createField(boss, catalogue, { entity: "nope.thing", label: "x", type: "text" })).rejects.toThrow("doesn't exist");
    await expect(createField(boss, catalogue, { entity: E, label: "Size", type: "select", options: ["Small"] })).rejects.toThrow("at least two choices");
    await expect(createField(boss, catalogue, { entity: E, label: "Size", type: "select", options: ["S", "s"] })).rejects.toThrow("must all be different");
    await createField(boss, catalogue, { entity: E, label: "Credit limit", type: "number" });
    await createField(boss, catalogue, { entity: E, label: "Since", type: "date" });
    await createField(boss, catalogue, { entity: E, label: "VIP", type: "boolean" });
    await createField(boss, catalogue, { entity: E, label: "Tier", type: "select", options: ["Gold", "Silver", "Bronze"] });
    await createField(boss, catalogue, { entity: E, label: "Notes", type: "multiline" });
    expect((await listFields(reader, E)).map((x) => x.key)).toEqual(["trade_licence", "credit_limit", "since", "vip", "tier", "notes"]);
  });
});

describe("filling them in", () => {
  it("checks each value against its kind", async () => {
    await expect(saveValues(boss, catalogue, E, party, { trade_licence: "TL-2024-117", credit_limit: "abc" })).rejects.toThrow("must be a number");
    await expect(saveValues(boss, catalogue, E, party, { trade_licence: "TL-1", since: "31/12/2024" })).rejects.toThrow("must be a date");
    await expect(saveValues(boss, catalogue, E, party, { trade_licence: "TL-1", tier: "Platinum" })).rejects.toThrow("choose one of Gold, Silver, Bronze");
    await expect(saveValues(boss, catalogue, E, party, { trade_licence: "TL-1", mystery: "x" })).rejects.toThrow('no field "mystery"');
    await expect(saveValues(boss, catalogue, E, party, { trade_licence: "x".repeat(501) })).rejects.toThrow("too long");
    await expect(saveValues(boss, catalogue, E, party, { trade_licence: "  " })).rejects.toThrow("is required");
    // nothing from the failed attempts was kept
    expect((await getValues(boss, catalogue, E, party)).every((f) => f.value === null)).toBe(true);
  });

  it("saves and shows values with their real types", async () => {
    await saveValues(boss, catalogue, E, party, { trade_licence: "TL-2024-117", credit_limit: "1,250,000.50", since: "2024-03-01", vip: true, tier: "Gold", notes: "Pays on the 5th." });
    const v = Object.fromEntries((await getValues(reader, catalogue, E, party)).map((f) => [f.key, f.value]));
    expect(v).toEqual({ trade_licence: "TL-2024-117", credit_limit: 1250000.5, since: "2024-03-01", vip: true, tier: "Gold", notes: "Pays on the 5th." });
  });

  it("clearing an optional value removes it; a required one can't be cleared", async () => {
    await saveValues(boss, catalogue, E, party, { tier: "", vip: false });
    const v = Object.fromEntries((await getValues(boss, catalogue, E, party)).map((f) => [f.key, f.value]));
    expect(v.tier).toBeNull();
    expect(v.vip).toBeNull();
    await expect(saveValues(boss, catalogue, E, party, { trade_licence: "" })).rejects.toThrow("is required");
  });

  it("is limited to people who may change the record; readers only read", async () => {
    await expect(saveValues(reader, catalogue, E, party, { notes: "x" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(getValues(reader, catalogue, E, party)).resolves.toBeTruthy();
    await saveValues(clerk, catalogue, E, party, { notes: "Updated by the clerk." });
    expect((await getValues(boss, catalogue, E, party)).find((f) => f.key === "notes")!.value).toBe("Updated by the clerk.");
  });

  it("a record in another company is out of reach", async () => {
    await expect(getValues(boss, catalogue, E, otherParty)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(saveValues(boss, catalogue, E, otherParty, { notes: "x" })).rejects.toBeInstanceOf(ForbiddenError);
    expect(await listFields(outsider, E)).toEqual([]); // and so are the definitions
  });
});

describe("changing fields", () => {
  it("switching off hides a field but keeps what was entered", async () => {
    const tier = (await listFields(boss, E)).find((f) => f.key === "notes")!;
    await updateField(boss, tier.id, { isActive: false });
    expect((await getValues(boss, catalogue, E, party)).some((f) => f.key === "notes")).toBe(false);
    await expect(saveValues(boss, catalogue, E, party, { notes: "x" })).rejects.toThrow('no field "notes"');
    await updateField(boss, tier.id, { isActive: true });
    expect((await getValues(boss, catalogue, E, party)).find((f) => f.key === "notes")!.value).toBe("Updated by the clerk.");
  });

  it("the kind can't change once values exist, but can before", async () => {
    const f = (await listFields(boss, E)).find((x) => x.key === "credit_limit")!;
    await expect(updateField(boss, f.id, { type: "text" })).rejects.toThrow("can't change");
    const fresh = await createField(boss, catalogue, { entity: E, label: "Spare", type: "text" });
    await updateField(boss, fresh.id, { type: "number" });
    expect((await listFields(boss, E)).find((x) => x.key === "spare")!.type).toBe("number");
    await expect(updateField(reader, f.id, { label: "x" })).rejects.toBeInstanceOf(ForbiddenError);
    void FieldError;
  });

  it("the choices of a choice field can be changed", async () => {
    const f = (await listFields(boss, E)).find((x) => x.key === "tier")!;
    await updateField(boss, f.id, { options: ["Gold", "Silver", "Bronze", "Platinum"] });
    await saveValues(boss, catalogue, E, party, { tier: "Platinum" });
    expect((await getValues(boss, catalogue, E, party)).find((x) => x.key === "tier")!.value).toBe("Platinum");
  });
});
