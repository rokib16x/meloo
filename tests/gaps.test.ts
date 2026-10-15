import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createProduct, importProducts, listProducts, listUnits } from "../modules/catalog/service";
import { importParties, listParties } from "../modules/contacts/service";
import { receiveStock, listLocations, reorderReport, setReorderPoint } from "../modules/inventory/service";
import { completePasswordReset } from "../src/platform/auth/reset";
import { login } from "../src/platform/auth/session";
import { csvCell, parseCsv, parseCsvObjects, toCsv } from "../src/platform/csv";
import { inviteUser, listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import type { Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let t: string;
let boss: Ctx;

beforeAll(async () => {
  await freshDb();
  process.env.MELOO_BASE_URL = "https://erp.example.test";
  t = await newTenant("gaps");
  await installModules(t, catalogue, ["inventory", "contacts"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  await setUserRoles(boss, boss.userId, ["Owner", "Products Manager", "Contacts Manager", "Inventory Manager"].map((n) => roles.find((r) => r.name === n)!.id));
});
afterAll(closePools);

describe("csv", () => {
  it("round-trips quotes, commas and newlines", () => {
    const rows = [["a,b", 'say "hi"', "two\nlines"], ["x", "", "y"]];
    expect(parseCsv(toCsv(["h1", "h2", "h3"], rows))).toEqual([["h1", "h2", "h3"], ...rows]);
  });
  it("neutralises formulas but leaves plain numbers", () => {
    expect(csvCell("=HYPERLINK(\"x\")")).toBe("\"'=HYPERLINK(\"\"x\"\")\"");
    expect(csvCell("-12.50")).toBe("-12.50");
    expect(csvCell("@cmd")).toBe("'@cmd");
  });
  it("reads objects by lower-cased header", () => {
    expect(parseCsvObjects("SKU,Name\r\nA1,Pen\r\n")).toEqual([{ sku: "A1", name: "Pen" }]);
  });
});

describe("import", () => {
  it("creates good rows and reports bad ones by line, without stopping", async () => {
    const unit = (await listUnits(boss)).units[0]!.name;
    const r = await importProducts(boss, `sku,name,unit,sale_price,category\nI1,Pen,${unit},10.5,Stationery\nI2,,${unit},1,\nI3,Ink,Nope,1,\nI1,Dup,${unit},1,\n`);
    expect(r.created).toBe(1);
    expect(r.errors).toHaveLength(3);
    expect(r.errors[0]).toMatch(/^Line 3:/);
    expect((await listProducts(boss, { q: "Pen" })).rows[0]!.sale_price).toBe("10.5000");
  });
  it("imports contacts and rejects a duplicate tax number", async () => {
    const r = await importParties(boss, "name,email,tax_id,customer\nAcme,a@x.test,T1,yes\nBeta,b@x.test,T1,yes\n");
    expect(r.created).toBe(1);
    expect(r.errors).toEqual(["Line 3: Another contact already has this BIN/TIN."]);
    expect((await listParties(boss, { role: "customer" })).total).toBe(1);
  });
});

describe("reorder points", () => {
  it("flags a product that falls below its minimum", async () => {
    const unit = (await listUnits(boss)).units[0]!.id;
    const p = await createProduct(boss, { sku: "R1", name: "Reorder me", uomId: unit });
    await setReorderPoint(boss, { productId: p.id, minQty: "10", reorderQty: "50" });
    const where = (await listLocations(boss)).find((l) => l.kind === "internal")!.id;
    let row = (await reorderReport(boss)).find((r) => r.sku === "R1")!;
    expect(row.short_by).toBe("10.0000");
    await receiveStock(boss, { productId: p.id, toLocationId: where, qty: "4" });
    row = (await reorderReport(boss)).find((r) => r.sku === "R1")!;
    expect(Number(row.short_by)).toBe(6);
    await receiveStock(boss, { productId: p.id, toLocationId: where, qty: "6" });
    expect(Number((await reorderReport(boss)).find((r) => r.sku === "R1")!.short_by)).toBe(0);
  });
});

describe("invitations", () => {
  it("emails a link that lets the person choose a password, and nobody knows one before", async () => {
    const id = await inviteUser(boss, { email: "New@Example.test", name: "Nia", roleIds: [] });
    const mail = (await withTenant(t, (tx) => tx.query("SELECT to_email, body FROM outbox WHERE to_email = 'new@example.test'"))).rows[0];
    expect(mail.body).toContain("https://erp.example.test/login/reset?token=");
    const token = /token=(\S+)/.exec(mail.body)![1]!;
    expect(await completePasswordReset(token, "a-good-long-password")).toBe("ok");
    expect(await completePasswordReset(token, "another-good-password")).toBe("invalid");
    expect(await login((await withTenant(t, (tx) => tx.query("SELECT slug FROM tenant"))).rows[0].slug, "new@example.test", "a-good-long-password")).toBeTruthy();
    expect(id).toBeTruthy();
    await expect(inviteUser(boss, { email: "new@example.test", name: "Again", roleIds: [] })).rejects.toThrow(/already exists/);
  });
});
