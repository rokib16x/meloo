import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listJournals } from "../modules/accounting/service";
import { financeDashboard } from "../modules/billing/dashboard";
import { postInvoice, registerPayment, saveInvoice } from "../modules/billing/service";
import { createParty } from "../modules/contacts/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { rootOutletId } from "../src/platform/org/outlets";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let t: string, boss: Ctx, hq: string, cust: string, supp: string, bank: string;
const day = (n: number) => new Date(Date.now() + n * 86400_000).toISOString().slice(0, 10);

beforeAll(async () => {
  await freshDb();
  t = await newTenant("dash");
  await installModules(t, catalogue, ["billing"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  await setUserRoles(boss, boss.userId, ["Owner", "Chief Accountant", "Contacts Manager", "Billing Manager"].map((n) => roles.find((r) => r.name === n)!.id));
  hq = await withTenant(t, rootOutletId);
  bank = (await listJournals(boss)).find((j) => j.code === "BNK")!.id;
  cust = (await createParty(boss, { name: "Star Kebab", isCustomer: true })).id;
  supp = (await createParty(boss, { name: "Frost Imports", isSupplier: true })).id;
});
afterAll(closePools);

const doc = (kind: "out_invoice" | "in_bill", party: string, date: string, amount: string, termsDays = 10, post = true) =>
  saveInvoice(boss, { kind, outletId: hq, partyId: party, invoiceDate: date, termsDays, lines: [{ description: "x", qty: "1", unitPrice: amount, taxRate: "15" }] }).then((d) => (post ? postInvoice(boss, d.id) : d));

describe("finance dashboard", () => {
  it("is empty for a new company", async () => {
    const d = await financeDashboard(boss);
    expect(d.receivable).toBe("0.00");
    expect(d.sales.months).toHaveLength(6);
    expect(d.sales.open).toEqual({ count: 0, amount: "0.00" });
  });

  it("counts drafts, unpaid and late invoices with exact sums, and fills the month bars", async () => {
    const late = await doc("out_invoice", cust, day(-30), "1000"); // 1150, due 20 days ago
    await doc("out_invoice", cust, day(0), "200"); // 230, not due yet
    await doc("out_invoice", cust, day(0), "50", 10, false); // draft
    const paid = await doc("out_invoice", cust, day(-1), "100"); // 115
    await registerPayment(boss, { kind: "in", partyId: cust, amount: "115", date: day(0), journalId: bank, outletId: hq, allocations: [{ invoiceId: paid.id, amount: "115" }] });
    await registerPayment(boss, { kind: "in", partyId: cust, amount: "150", date: day(0), journalId: bank, outletId: hq, allocations: [{ invoiceId: late.id, amount: "150" }] });
    await doc("in_bill", supp, day(-5), "400"); // 460, due in 5 days
    const d = await financeDashboard(boss);
    expect(d.sales.drafts).toBe(1);
    expect(d.sales.open).toEqual({ count: 2, amount: "1230.00" }); // 1000 + 230 left on the first two
    expect(d.sales.late).toEqual({ count: 1, amount: "1000.00" });
    expect(d.receivable).toBe("1230.00");
    expect(d.purchases.open).toEqual({ count: 1, amount: "460.00" });
    expect(d.purchases.late.count).toBe(0);
    expect(d.payable).toBe("460.00");
    const thisMonth = d.sales.months[5]!.value + d.sales.months[4]!.value;
    expect(thisMonth).toBeCloseTo(1150 + 230 + 115, 2);
  });

  it("reports the bank balance and the VAT of this month, and needs permission to read invoices", async () => {
    const d = await financeDashboard(boss);
    expect(d.bank).toEqual({ balance: "265.00", toMatch: 0 });
    expect(d.vatThisMonth).toMatch(/^-?\d+\.\d{2}$/); // which of these invoices fall in this month depends on today's date
    await expect(financeDashboard(await newUser(t, "nobody"))).rejects.toBeInstanceOf(ForbiddenError);
  });
});
