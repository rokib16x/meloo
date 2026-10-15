import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createProduct, getProduct, listProducts, listUnits, productAccess, updateProduct } from "../modules/catalog/service";
import { createParty, getParty, listParties, partyAccess, updateParty } from "../modules/contacts/service";
import { getRow, updateRow } from "../src/platform/data/crud";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { listFieldRules, ruleableFields, setFieldRule } from "../src/platform/security/fields";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let t: string, other: string;
let boss: Ctx, manager: Ctx, clerk: Ctx, outsider: Ctx;
let unit: string, product: string, party: string;
const P = "catalog.product";

beforeAll(async () => {
  await freshDb();
  t = await newTenant("fields");
  other = await newTenant("fields-other");
  await installModules(t, catalogue, ["catalog", "contacts"]);
  await installModules(other, catalogue, ["catalog", "contacts"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, [id("Owner"), id("Products Manager"), id("Contacts Manager")]);
  manager = await newUser(t, "mia");
  clerk = await newUser(t, "cleo");
  // "manager" holds the privileged group (security administration); "clerk" can edit products and contacts but is not in it.
  await setUserRoles(boss, manager.userId, [id("Owner"), id("Products Manager"), id("Contacts Manager")]);
  await setUserRoles(boss, clerk.userId, [id("Products Manager"), id("Contacts Manager")]);
  outsider = await newUser(other, "olly", "Owner");
  unit = (await listUnits(boss)).units[0]!.id;
  product = (await createProduct(boss, { sku: "WID", name: "Widget", uomId: unit, cost: "40", salePrice: "100" })).id;
  party = (await createParty(boss, { name: "KFC", isCustomer: true, email: "ap@kfc.test", phone: "+8801", taxId: "BIN-77" })).id;
});
afterAll(closePools);

describe("without a rule", () => {
  it("the record's own permissions decide", async () => {
    expect((await getProduct(clerk, product)).cost).toBe("40.0000");
    expect(await productAccess(clerk)).toEqual({ hidden: [], locked: [] });
  });
});

describe("setting rules", () => {
  it("only security administrators set them, on real fields, with real groups", async () => {
    await expect(setFieldRule(clerk, catalogue, { entity: P, field: "cost", readGroups: ["base.security_admin"], writeGroups: [] })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(setFieldRule(boss, catalogue, { entity: P, field: "nope", readGroups: ["base.security_admin"], writeGroups: [] })).rejects.toThrow("doesn't exist");
    await expect(setFieldRule(boss, catalogue, { entity: P, field: "cost", readGroups: ["no.such.group"], writeGroups: [] })).rejects.toThrow("Unknown permission group");
    expect(await ruleableFields(boss, catalogue, P)).toEqual(expect.arrayContaining(["cost", "sale_price", "name"]));
    expect(await ruleableFields(boss, catalogue, P)).not.toContain("tenant_id");
    await setFieldRule(boss, catalogue, { entity: P, field: "cost", readGroups: ["base.security_admin"], writeGroups: [] });
    expect((await listFieldRules(boss))[0]).toMatchObject({ entity: P, field: "cost", read_groups: ["base.security_admin"] });
  });
});

describe("hiding a field", () => {
  it("people without the group don't see it, in a record or a list", async () => {
    const seen = await getProduct(clerk, product);
    expect(seen.name).toBe("Widget");
    expect("cost" in seen).toBe(false);
    expect((await listProducts(clerk)).rows.every((r) => !("cost" in r))).toBe(true);
    expect(await productAccess(clerk)).toEqual({ hidden: ["cost"], locked: ["cost"] });
  });

  it("people with the group see it as before", async () => {
    expect((await getProduct(manager, product)).cost).toBe("40.0000");
    expect((await listProducts(manager)).rows[0]!.cost).toBe("40.0000");
  });

  it("the system itself still reads the real value (stock valuation, ordering), only the screen is redacted", async () => {
    const raw = await withTenant(t, (tx) => getRow<{ cost: string }>(tx, clerk, catalogue, P, product));
    expect(raw.cost).toBe("40.0000");
  });

  it("a hidden field can't be changed, and saving the rest of the form still works", async () => {
    // an edit screen that omits the cost sends the default "0": that must not wipe the real cost
    await updateProduct(clerk, product, { sku: "WID", name: "Widget Plus", uomId: unit, salePrice: "110" }).catch((e) => { throw e; });
    const after = await withTenant(t, (tx) => getRow<{ cost: string; name: string; sale_price: string }>(tx, boss, catalogue, P, product));
    expect(after).toMatchObject({ name: "Widget Plus", sale_price: "110.0000", cost: "40.0000" });
    // code that tries to change it directly is refused
    await expect(withTenant(t, (tx) => updateRow(tx, clerk, catalogue, P, product, { cost: "1" }))).rejects.toBeInstanceOf(ForbiddenError);
    // ... but writing the value it already has is not a change
    await expect(withTenant(t, (tx) => updateRow(tx, clerk, catalogue, P, product, { cost: "40.0000", name: "Widget Plus" }))).resolves.toBeTruthy();
  });

  it("a new record made by someone who can't set the field gets its default", async () => {
    const p = await createProduct(clerk, { sku: "NEW", name: "New thing", uomId: unit, cost: "999", salePrice: "5" });
    expect((await withTenant(t, (tx) => getRow<{ cost: string }>(tx, boss, catalogue, P, p.id))).cost).toBe("0.0000");
  });
});

describe("making a field read-only for some", () => {
  it("everyone sees it, but only the write group changes it", async () => {
    await setFieldRule(boss, catalogue, { entity: P, field: "sale_price", readGroups: [], writeGroups: ["base.security_admin"] });
    expect((await getProduct(clerk, product)).sale_price).toBe("110.0000");
    expect(await productAccess(clerk)).toEqual({ hidden: ["cost"], locked: ["cost", "sale_price"] });
    await updateProduct(clerk, product, { sku: "WID", name: "Widget Plus", uomId: unit, salePrice: "1" });
    expect((await getProduct(manager, product)).sale_price).toBe("110.0000"); // the clerk's attempt was dropped
    await updateProduct(manager, product, { sku: "WID", name: "Widget Plus", uomId: unit, salePrice: "120", cost: "40" });
    expect((await getProduct(manager, product)).sale_price).toBe("120.0000");
  });
});

describe("contacts, and search", () => {
  it("hides contact fields and doesn't let searching reveal them", async () => {
    await setFieldRule(boss, catalogue, { entity: "contacts.party", field: "tax_id", readGroups: ["base.security_admin"], writeGroups: [] });
    expect("tax_id" in (await getParty(clerk, party))).toBe(false);
    expect((await getParty(manager, party)).tax_id).toBe("BIN-77");
    expect((await listParties(manager, { q: "BIN-77" })).rows).toHaveLength(1);
    expect((await listParties(clerk, { q: "BIN-77" })).rows).toHaveLength(0); // can't find a contact by a number they can't see
    expect((await listParties(clerk, { q: "KFC" })).rows).toHaveLength(1);
    await updateParty(clerk, party, { name: "KFC Bangladesh", isCustomer: true }).catch(() => undefined);
    expect((await partyAccess(clerk)).hidden).toEqual(["tax_id"]);
  });
});

describe("removing and isolating rules", () => {
  it("empty lists remove the rule", async () => {
    await setFieldRule(boss, catalogue, { entity: P, field: "cost", readGroups: [], writeGroups: [] });
    expect((await getProduct(clerk, product)).cost).toBe("40.0000");
    expect((await listFieldRules(boss)).some((r) => r.field === "cost")).toBe(false);
  });
  it("rules of one company never touch another", async () => {
    expect(await listFieldRules(outsider)).toEqual([]);
  });
});
