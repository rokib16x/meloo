import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createParty } from "../modules/contacts/service";
import { getCompany, mushak63, saveCompany } from "../modules/billing/mushak";
import { postInvoice, saveInvoice } from "../modules/billing/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { rootOutletId } from "../src/platform/org/outlets";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { UserError } from "../src/platform/errors";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let boss: Ctx, clerk: Ctx, nobody: Ctx, hq: string, cust: string, supp: string;
const TODAY = new Date().toISOString().slice(0, 10);

beforeAll(async () => {
  await freshDb();
  const t = await newTenant("mushak");
  await installModules(t, catalogue, ["billing"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Chief Accountant", "Contacts Manager", "Billing Manager"].map(id));
  clerk = await newUser(t, "cleo");
  nobody = await newUser(t, "nobody");
  await setUserRoles(boss, clerk.userId, [id("Billing Clerk")]);
  hq = await withTenant(t, rootOutletId);
  cust = (await createParty(boss, { name: "Star Kebab", legalName: "Star Kebab Ltd", taxId: "1234567890123", isCustomer: true, addressLine: "House 4, Road 2", city: "Dhaka" })).id;
  supp = (await createParty(boss, { name: "Frost Imports", isSupplier: true })).id;
});
afterAll(closePools);

const invoice = async (kind: "out_invoice" | "in_bill", party: string, post = true) => {
  const d = await saveInvoice(boss, { kind, outletId: hq, partyId: party, invoiceDate: TODAY, ref: kind === "in_bill" ? "S-1" : undefined, lines: [{ description: "Catering", qty: "3", unitPrice: "1000", taxRate: "15" }, { description: "Delivery", qty: "1", unitPrice: "200", taxRate: "5", discountPct: "10" }] });
  return post ? postInvoice(boss, d.id) : d;
};

describe("company details", () => {
  it("start empty, keep the BIN as digits only, and are changed by managers", async () => {
    expect(await getCompany(clerk)).toMatchObject({ legal_name: null, bin: null });
    await saveCompany(boss, { legalName: "Demo Co Ltd", bin: "123-456-789-0123", address: "Plot 9, Gulshan, Dhaka", phone: "+8801700000000", email: "accounts@demo.test" });
    expect(await getCompany(clerk)).toMatchObject({ legal_name: "Demo Co Ltd", bin: "1234567890123", address: "Plot 9, Gulshan, Dhaka", trade_name: expect.any(String) });
    await expect(saveCompany(clerk, { legalName: "x" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(saveCompany(boss, { bin: "12345" })).rejects.toThrow("13 digits");
    await expect(saveCompany(boss, { email: "nope" })).rejects.toBeInstanceOf(UserError);
    await expect(getCompany(nobody)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("VAT challan (Mushak 6.3)", () => {
  it("lists each line's value without VAT, its VAT rate and VAT, with exact totals and the buyer's BIN", async () => {
    const inv = await invoice("out_invoice", cust);
    const m = await mushak63(clerk, inv.id);
    expect(m.number).toBe(inv.number);
    expect(m.seller).toMatchObject({ legal_name: "Demo Co Ltd", bin: "1234567890123" });
    expect(m.buyer).toEqual({ name: "Star Kebab", legal_name: "Star Kebab Ltd", bin: "1234567890123", address: "House 4, Road 2, Dhaka" });
    expect(m.lines.map((l) => [l.seq, l.description, l.value, l.vat_rate, l.vat, l.total])).toEqual([
      [1, "Catering", "3000.00", "15.0000", "450.00", "3450.00"],
      [2, "Delivery", "180.00", "5.0000", "9.00", "189.00"],
    ]);
    expect(m.totals).toEqual({ value: "3180.00", vat: "459.00", total: "3639.00" });
    expect(m.missing).toEqual([]);
  });

  it("says what is still missing about the seller, and refuses drafts and supplier bills", async () => {
    await saveCompany(boss, { legalName: "Demo Co Ltd" });
    const inv = await invoice("out_invoice", cust);
    expect((await mushak63(boss, inv.id)).missing).toEqual(["your BIN", "your address"]);
    const draft = await invoice("out_invoice", cust, false);
    await expect(mushak63(boss, draft.id)).rejects.toThrow("Post the invoice first");
    const bill = await invoice("in_bill", supp);
    await expect(mushak63(boss, bill.id)).rejects.toThrow("customer invoices");
    await expect(mushak63(boss, "00000000-0000-0000-0000-000000000000")).rejects.toThrow("isn't available");
    await expect(mushak63(nobody, inv.id)).rejects.toBeInstanceOf(ForbiddenError);
  });
});
