import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getMove, listJournals, trialBalance } from "../modules/accounting/service";
import { cancelPayment, getInvoice, listWithholding, postInvoice, registerPayment, saveInvoice, saveWithholding, setWithholdingActive, withholdingReport } from "../modules/billing/service";
import { createParty } from "../modules/contacts/service";
import { UserError } from "../src/platform/errors";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { rootOutletId } from "../src/platform/org/outlets";
import type { Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let t: string, boss: Ctx, hq: string, bank: string, cust: string, supp: string, tds: string, custTax: string;
const TODAY = new Date().toISOString().slice(0, 10);
const bal = async (code: string) => (await trialBalance(boss)).rows.find((r) => r.code === code)?.balance ?? "0.00";

beforeAll(async () => {
  await freshDb();
  t = await newTenant("wh");
  await installModules(t, catalogue, ["billing"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  await setUserRoles(boss, boss.userId, ["Owner", "Chief Accountant", "Contacts Manager", "Billing Manager"].map((n) => roles.find((r) => r.name === n)!.id));
  hq = await withTenant(t, rootOutletId);
  bank = (await listJournals(boss)).find((j) => j.code === "BNK")!.id;
  cust = (await createParty(boss, { name: "Star Kebab", isCustomer: true })).id;
  supp = (await createParty(boss, { name: "Frost Imports", isSupplier: true })).id;
  await saveWithholding(boss, { name: "Supplier tax 5%", rate: 5, scope: "purchase" });
  await saveWithholding(boss, { name: "Customer tax 3%", rate: "3", scope: "sales" });
  const all = await listWithholding(boss);
  tds = all.find((x) => x.name === "Supplier tax 5%")!.id;
  custTax = all.find((x) => x.name === "Customer tax 3%")!.id;
});
afterAll(closePools);

describe("withholding tax on payments", () => {
  it("is set up with a name and rate, once", async () => {
    await expect(saveWithholding(boss, { name: "Supplier tax 5%", rate: 5 })).rejects.toThrow("already exists");
    await expect(saveWithholding(boss, { name: "Zero", rate: 0 })).rejects.toBeInstanceOf(UserError);
    expect((await listWithholding(boss, { kind: "out" })).map((x) => x.name)).toEqual(["Supplier tax 5%"]);
    expect((await listWithholding(boss, { kind: "in" })).map((x) => x.name)).toEqual(["Customer tax 3%"]);
  });

  it("holds tax back from a supplier: the bank pays less, the tax is owed, the bill is fully settled", async () => {
    const b = await saveInvoice(boss, { kind: "in_bill", outletId: hq, partyId: supp, invoiceDate: TODAY, ref: "S-1", lines: [{ description: "Services", qty: "1", unitPrice: "1000", taxRate: "15" }] });
    const bill = await postInvoice(boss, b.id); // total 1150.00, untaxed 1000.00
    const before = { bank: await bal("1010"), owed: await bal("2110"), payable: await bal("2000") };
    const pay = await registerPayment(boss, { kind: "out", partyId: supp, amount: "1150", date: TODAY, journalId: bank, outletId: hq, allocations: [{ invoiceId: bill.id, amount: "1150" }], withholdingCategoryId: tds });
    expect(pay).toMatchObject({ withholding_amount: "50.00", withholding_category_id: tds });
    const entry = await getMove(boss, pay.move_id);
    expect(entry.total_debit).toBe("1150.00");
    expect(entry.total_credit).toBe("1150.00");
    expect(Number(await bal("1010")) - Number(before.bank)).toBeCloseTo(-1100, 2);
    expect(Number(await bal("2110")) - Number(before.owed)).toBeCloseTo(-50, 2); // liabilities are negative in the trial balance sign convention
    expect((await getInvoice(boss, bill.id)).residual).toBe("0.00");
    void before.payable;
  });

  it("holds tax on a customer's payment: the bank gets less and a tax asset is booked", async () => {
    const i = await saveInvoice(boss, { kind: "out_invoice", outletId: hq, partyId: cust, invoiceDate: TODAY, lines: [{ description: "Goods", qty: "10", unitPrice: "100", taxRate: "15" }] });
    const inv = await postInvoice(boss, i.id); // 1150 total, 1000 untaxed
    const before = { bank: await bal("1010"), asset: await bal("1310") };
    const pay = await registerPayment(boss, { kind: "in", partyId: cust, amount: "1150", date: TODAY, journalId: bank, outletId: hq, allocations: [{ invoiceId: inv.id, amount: "1150" }], withholdingCategoryId: custTax });
    expect(pay.withholding_amount).toBe("30.00");
    expect(Number(await bal("1010")) - Number(before.bank)).toBeCloseTo(1120, 2);
    expect(Number(await bal("1310")) - Number(before.asset)).toBeCloseTo(30, 2);
    expect((await getInvoice(boss, inv.id)).residual).toBe("0.00");
  });

  it("works on the untaxed share of a part payment", async () => {
    const i = await saveInvoice(boss, { kind: "in_bill", outletId: hq, partyId: supp, invoiceDate: TODAY, lines: [{ description: "Rent", qty: "1", unitPrice: "2000", taxRate: "15" }] });
    const bill = await postInvoice(boss, i.id); // 2300 total, 2000 untaxed
    const pay = await registerPayment(boss, { kind: "out", partyId: supp, amount: "1150", date: TODAY, journalId: bank, outletId: hq, allocations: [{ invoiceId: bill.id, amount: "1150" }], withholdingCategoryId: tds });
    expect(pay.withholding_amount).toBe("50.00"); // half of the bill: 1000 untaxed x 5%
  });

  it("refuses the wrong direction, a missing invoice, inactive categories, and cancels cleanly", async () => {
    const i = await postInvoice(boss, (await saveInvoice(boss, { kind: "in_bill", outletId: hq, partyId: supp, invoiceDate: TODAY, lines: [{ description: "x", qty: "1", unitPrice: "100" }] })).id);
    const base = { kind: "out" as const, partyId: supp, amount: "100", date: TODAY, journalId: bank, outletId: hq };
    await expect(registerPayment(boss, { ...base, allocations: [{ invoiceId: i.id, amount: "100" }], withholdingCategoryId: custTax })).rejects.toThrow("from customers");
    await expect(registerPayment(boss, { ...base, withholdingCategoryId: tds })).rejects.toThrow("at least one invoice");
    await setWithholdingActive(boss, tds, false);
    await expect(registerPayment(boss, { ...base, allocations: [{ invoiceId: i.id, amount: "100" }], withholdingCategoryId: tds })).rejects.toThrow("switched off");
    await setWithholdingActive(boss, tds, true);
    const before = { owed: await bal("2110"), bank: await bal("1010") };
    const p = await registerPayment(boss, { ...base, allocations: [{ invoiceId: i.id, amount: "100" }], withholdingCategoryId: tds });
    expect(p.withholding_amount).toBe("5.00");
    await cancelPayment(boss, p.id).catch(() => undefined);
    // Un-apply first, then cancel: the payment's entry (with the tax line) is reversed as a whole.
    const alloc = (await getInvoice(boss, i.id)).allocations[0]!;
    const { unallocate } = await import("../modules/billing/service");
    await unallocate(boss, alloc.id);
    await cancelPayment(boss, p.id);
    expect(await bal("2110")).toBe(before.owed);
    expect(await bal("1010")).toBe(before.bank);
  });

  it("reports what was held back in the period, excluding cancelled payments", async () => {
    const r = await withholdingReport(boss, { from: TODAY, to: TODAY });
    expect(r.rows.map((x) => [x.kind, x.withheld_base]).sort()).toEqual([["in", "30.00"], ["out", "50.00"], ["out", "50.00"]].sort());
    expect(r.owed).toBe("100.00");
    expect(r.claimable).toBe("30.00");
    await expect(withholdingReport(boss, { from: "x", to: TODAY })).rejects.toBeInstanceOf(UserError);
  });
});
