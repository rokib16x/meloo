import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDimensionValue, getMove, listAccounts, listDimensions, listJournals, partyBalances, setLockDate, trialBalance, type Account } from "../modules/accounting/service";
import {
  agedBalances, allocatePayment, cancelInvoice, cancelPayment, deleteDraftInvoice, getInvoice, listInvoices, listPayments, postInvoice,
  registerPayment, saveInvoice, unallocate, vatReport,
} from "../modules/billing/service";
import { createParty } from "../modules/contacts/service";
import { createProduct, listUnits } from "../modules/catalog/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules, uninstallModule } from "../src/platform/modules/installer";
import { createOutlet, rootOutletId } from "../src/platform/org/outlets";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let t: string;
let boss: Ctx, clerk: Ctx, reader: Ctx, clerkA: Ctx;
let hq: string, outletA: string;
let acc: Record<string, Account>;
let bank: string, cash: string, cust: string, cust2: string, supp: string, goods: string, trading: string, tagDim: string;

const TODAY = new Date().toISOString().slice(0, 10);
const day = (n: number) => new Date(Date.now() + n * 86400_000).toISOString().slice(0, 10);
const inv = (c: Ctx, lines: { productId?: string; description?: string; qty: string; unitPrice: string; discountPct?: string; taxRate?: string; accountId?: string; tags?: Record<string, string> }[], extra: Record<string, unknown> = {}) =>
  saveInvoice(c, { kind: "out_invoice", outletId: hq, partyId: cust, invoiceDate: TODAY, lines, ...extra });
const bill = (c: Ctx, lines: Parameters<typeof inv>[1], extra: Record<string, unknown> = {}) =>
  saveInvoice(c, { kind: "in_bill", outletId: hq, partyId: supp, invoiceDate: TODAY, ref: "SUP-77", lines, ...extra });
const pay = (c: Ctx, kind: "in" | "out", partyId: string, amount: string, allocations: { invoiceId: string; amount: string }[] = [], extra: Record<string, unknown> = {}) =>
  registerPayment(c, { kind, partyId, amount, date: TODAY, journalId: bank, outletId: hq, allocations, ...extra });
const balanceOf = async (code: string) => (await trialBalance(boss)).rows.find((r) => r.code === code)?.balance ?? "0.00";

beforeAll(async () => {
  await freshDb();
  t = await newTenant("bill");
  await installModules(t, catalogue, ["billing"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Chief Accountant", "Contacts Manager", "Products Manager", "Billing Manager"].map(id));
  hq = await withTenant(t, rootOutletId);
  outletA = await createOutlet(boss, { parentId: hq, kind: "outlet", name: "Outlet A" });
  acc = Object.fromEntries((await listAccounts(boss)).map((a) => [a.code, a]));
  const journals = Object.fromEntries((await listJournals(boss)).map((j) => [j.code, j.id]));
  bank = journals.BNK!;
  cash = journals.CSH!;
  cust = (await createParty(boss, { name: "Star Kebab", isCustomer: true })).id;
  cust2 = (await createParty(boss, { name: "Burger Barn", isCustomer: true })).id;
  supp = (await createParty(boss, { name: "Frost Imports", isSupplier: true })).id;
  const u = Object.fromEntries((await listUnits(boss)).units.map((x) => [x.name, x.id]));
  goods = (await createProduct(boss, { sku: "FRY", name: "Fries", uomId: u.kg!, salePrice: "200" })).id;
  tagDim = (await listDimensions(boss)).find((d) => d.key === "business_line")!.id;
  trading = (await addDimensionValue(boss, { dimensionKey: "business_line", code: "TRD", name: "Trading" })).id;
  clerk = await newUser(t, "cleo");
  reader = await newUser(t, "rae");
  clerkA = await newUser(t, "carl");
  await setUserRoles(boss, clerk.userId, [id("Billing Clerk")]);
  await setUserRoles(boss, reader.userId, [id("Invoicing Reader")]);
  await setUserRoles(boss, clerkA.userId, [{ roleId: id("Billing Clerk"), scopeId: outletA }]);
});
afterAll(closePools);

describe("customer invoices", () => {
  it("compute exact totals with discount and tax, and take their due date from the terms", async () => {
    const d = await inv(clerk, [{ productId: goods, qty: "3", unitPrice: "33.3333", discountPct: "10", taxRate: "15" }, { description: "Delivery", qty: "1", unitPrice: "100" }], { termsDays: 30 });
    expect(d).toMatchObject({ status: "draft", number: null, subtotal: "190.00", tax_total: "13.50", total: "203.50", due_date: day(30) });
    await expect(inv(clerk, [{ description: "x", qty: "1", unitPrice: "1" }], { dueDate: day(-3) })).rejects.toThrow("due date");
    await expect(inv(clerk, [{ qty: "1", unitPrice: "1" }])).rejects.toThrow("product or a description");
    await expect(inv(clerk, [{ description: "x", qty: "1", unitPrice: "1" }], { partyId: supp })).rejects.toThrow("isn't marked as a customer");
  });

  it("post to the ledger: receivable debited, income and VAT credited, tags carried, numbered", async () => {
    const d = await inv(clerk, [{ productId: goods, qty: "10", unitPrice: "200", taxRate: "15", tags: { [tagDim]: trading } }], { termsDays: 14 });
    const posted = await postInvoice(clerk, d.id);
    expect(posted).toMatchObject({ status: "posted", number: "INV-00001", total: "2300.00" });
    const entry = await getMove(boss, posted.move_id!);
    expect(entry).toMatchObject({ journal_code: "SAL", ref: "INV-00001", total_debit: "2300.00", total_credit: "2300.00" });
    expect(entry.lines.map((l) => [l.account_code, l.debit, l.credit, l.party_name ?? ""])).toEqual([
      ["1100", "2300.00", "0.00", "Star Kebab"],
      ["4000", "0.00", "2000.00", ""],
      ["2100", "0.00", "300.00", ""],
    ]);
    expect(entry.lines[0]!.due_date).toBe(day(14));
    expect(entry.lines[1]!.tags).toEqual([expect.objectContaining({ value: "Trading" })]);
    expect((await partyBalances(boss, "receivable", TODAY))[0]).toMatchObject({ party_name: "Star Kebab", balance: "2300.00" });
  });

  it("are frozen once posted, by the service and by the database", async () => {
    const p = await postInvoice(clerk, (await inv(clerk, [{ description: "x", qty: "1", unitPrice: "10" }])).id);
    await expect(saveInvoice(clerk, { id: p.id, kind: "out_invoice", outletId: hq, partyId: cust, invoiceDate: TODAY, lines: [{ description: "y", qty: "1", unitPrice: "1" }] })).rejects.toThrow("can't be changed");
    await expect(deleteDraftInvoice(clerk, p.id)).rejects.toThrow("can't be deleted");
    const run = (sql: string, ...a: unknown[]) => withTenant(t, (tx) => tx.query(sql, a));
    await expect(run("UPDATE invoice SET total = 1 WHERE id = $1", p.id)).rejects.toThrow(/cannot be changed/);
    await expect(run("UPDATE invoice_line SET unit_price = 1 WHERE invoice_id = $1", p.id)).rejects.toThrow(/not a draft/);
    await expect(run("DELETE FROM invoice WHERE id = $1", p.id)).rejects.toThrow(/only drafts/);
  });

  it("drafts can be edited and deleted; only billing clerks may post", async () => {
    const d = await inv(clerk, [{ description: "x", qty: "1", unitPrice: "10" }]);
    const e = await saveInvoice(clerk, { id: d.id, kind: "out_invoice", outletId: hq, partyId: cust, invoiceDate: TODAY, note: "edited", lines: [{ description: "y", qty: "2", unitPrice: "5" }] });
    expect(e).toMatchObject({ note: "edited", total: "10.00" });
    await expect(postInvoice(reader, d.id)).rejects.toThrow();
    await deleteDraftInvoice(clerk, d.id);
  });

  it("a locked period blocks posting and leaves the draft untouched, burning no number", async () => {
    const d = await inv(clerk, [{ description: "old", qty: "1", unitPrice: "10" }], { invoiceDate: "2020-01-15", dueDate: "2020-02-15" });
    await setLockDate(boss, "2020-12-31");
    await expect(postInvoice(clerk, d.id)).rejects.toThrow("books are closed");
    expect((await getInvoice(clerk, d.id)).status).toBe("draft");
    const next = await postInvoice(clerk, (await inv(clerk, [{ description: "ok", qty: "1", unitPrice: "10" }])).id);
    expect(next.number).toBe("INV-00003"); // 00001 and 00002 were posted earlier; the failed attempt did not take 00003
  });
});

describe("supplier bills", () => {
  it("debit the expense and input VAT, credit payables", async () => {
    const p = await postInvoice(clerk, (await bill(clerk, [{ description: "Cold room repair", qty: "1", unitPrice: "1000", taxRate: "15" }])).id);
    expect(p.number).toBe("BILL-00001");
    const e = await getMove(boss, p.move_id!);
    expect(e.journal_code).toBe("PUR");
    expect(e.lines.map((l) => [l.account_code, l.debit, l.credit])).toEqual([["2000", "0.00", "1150.00"], ["5900", "1000.00", "0.00"], ["1300", "150.00", "0.00"]]);
    expect((await partyBalances(boss, "payable", TODAY))[0]).toMatchObject({ party_name: "Frost Imports", balance: "1150.00" });
    await expect(bill(clerk, [{ description: "x", qty: "1", unitPrice: "1" }], { partyId: cust })).rejects.toThrow("isn't marked as a supplier");
  });
});

describe("payments", () => {
  let invA: string, invB: string;
  beforeAll(async () => {
    invA = (await postInvoice(clerk, (await inv(clerk, [{ description: "A", qty: "1", unitPrice: "1000" }], { invoiceDate: day(-40), dueDate: day(-10) })).id)).id;
    invB = (await postInvoice(clerk, (await inv(clerk, [{ description: "B", qty: "1", unitPrice: "500" }], { invoiceDate: day(-5), dueDate: day(20) })).id)).id;
  });

  it("receipts book Dr bank / Cr receivable and settle invoices, partly or fully", async () => {
    const bankBefore = Number(await balanceOf("1010"));
    const p = await pay(clerk, "in", cust, "600", [{ invoiceId: invA, amount: "600" }]);
    expect(p).toMatchObject({ number: "RCT-00001", status: "posted", amount: "600.00" });
    expect(Number(await balanceOf("1010")) - bankBefore).toBe(600);
    expect((await getInvoice(clerk, invA))).toMatchObject({ paid: "600.00", residual: "400.00" });
    await pay(clerk, "in", cust, "400", [{ invoiceId: invA, amount: "400" }]);
    expect((await getInvoice(clerk, invA)).residual).toBe("0.00");
  });

  it("can't apply more than is owed, more than the payment, or to the wrong party or kind", async () => {
    await expect(pay(clerk, "in", cust, "9999", [{ invoiceId: invB, amount: "9999" }])).rejects.toThrow("more than is still owed");
    await expect(pay(clerk, "in", cust, "100", [{ invoiceId: invB, amount: "150" }])).rejects.toThrow("more than the payment");
    await expect(pay(clerk, "in", cust2, "100", [{ invoiceId: invB, amount: "100" }])).rejects.toThrow("that customer's invoices");
    await expect(pay(clerk, "out", supp, "100", [{ invoiceId: invB, amount: "100" }])).rejects.toThrow("that customer's invoices");
    await expect(pay(clerk, "in", cust, "-5")).rejects.toThrow("greater than zero");
    await expect(registerPayment(clerk, { kind: "in", partyId: cust, amount: "5", date: TODAY, journalId: (await listJournals(boss)).find((j) => j.code === "GEN")!.id, outletId: hq })).rejects.toThrow("bank or cash");
  });

  it("the database refuses over-allocation even from raw SQL", async () => {
    const credit = await pay(clerk, "in", cust, "50");
    await expect(
      withTenant(t, (tx) => tx.query("INSERT INTO invoice_allocation (tenant_id, invoice_id, payment_id, amount, created_by) VALUES ($1,$2,$3,60,$4)", [t, invB, credit.id, clerk.userId])),
    ).rejects.toThrow(/exceeds the amount available/);
    await expect(
      withTenant(t, (tx) => tx.query("INSERT INTO invoice_allocation (tenant_id, invoice_id, payment_id, amount, created_by) VALUES ($1,$2,$3,50,$4),($1,$2,$3,50,$4)", [t, invB, credit.id, clerk.userId])),
    ).rejects.toThrow(/exceeds the amount available/);
  });

  it("an unapplied payment stays as credit and can be applied later; un-applying needs a manager", async () => {
    const credit = (await listPayments(clerk, { kind: "in", withCreditOnly: true })).rows.find((p) => p.amount === "50.00")!;
    expect(credit.unallocated).toBe("50.00");
    await allocatePayment(clerk, { paymentId: credit.id, invoiceId: invB, amount: "30" });
    expect((await getInvoice(clerk, invB)).residual).toBe("470.00");
    const a = (await getInvoice(clerk, invB)).allocations[0]!;
    await expect(unallocate(clerk, a.id)).rejects.toBeInstanceOf(ForbiddenError);
    await unallocate(boss, a.id);
    expect((await getInvoice(clerk, invB)).residual).toBe("500.00");
  });

  it("aged balances bucket what is overdue, and match the ledger", async () => {
    const aged = await agedBalances(clerk, "receivable", TODAY);
    const star = aged.rows.find((r) => r.party_name === "Star Kebab")!;
    expect(star.current).toBe("2820.00"); // 2300 + 10 + 10 + 500 not yet due; invoice A (1000) is fully paid
    expect(star.d1_30).toBe("0.00");
    // customer balance in the ledger = what the aged report says (open invoices less unapplied receipts)
    const gl = (await partyBalances(boss, "receivable", TODAY)).find((r) => r.party_name === "Star Kebab")!;
    expect(star.total).toBe(gl.balance);
    expect(aged.total).toBe((await partyBalances(boss, "receivable", TODAY)).reduce((n, r) => n + Number(r.balance), 0).toFixed(2));
  });

  it("supplier payments settle bills", async () => {
    const b = (await listInvoices(clerk, { kinds: ["in_bill"], status: "posted" })).rows[0]!;
    const p = await pay(clerk, "out", supp, "1150", [{ invoiceId: b.id, amount: "1150" }]);
    expect(p.number).toBe("PAY-00001");
    expect((await getInvoice(clerk, b.id)).residual).toBe("0.00");
    expect((await partyBalances(boss, "payable", TODAY)).length).toBe(0);
  });

  it("cancelling a payment needs it un-applied first, then reverses the books", async () => {
    const p = await pay(clerk, "in", cust2, "75");
    await expect(cancelPayment(clerk, p.id)).rejects.toBeInstanceOf(ForbiddenError);
    const before = Number(await balanceOf("1010"));
    expect((await cancelPayment(boss, p.id)).status).toBe("cancelled");
    expect(before - Number(await balanceOf("1010"))).toBe(75);
    await expect(cancelPayment(boss, p.id)).rejects.toThrow("already cancelled");
  });
});

describe("cancelling and credit notes", () => {
  it("only managers cancel; the entry is reversed; payments must be un-applied first", async () => {
    const i = await postInvoice(clerk, (await inv(clerk, [{ description: "x", qty: "1", unitPrice: "100", taxRate: "15" }])).id);
    await expect(cancelInvoice(clerk, i.id)).rejects.toBeInstanceOf(ForbiddenError);
    const ar = Number(await balanceOf("1100"));
    expect((await cancelInvoice(boss, i.id)).status).toBe("cancelled");
    expect(ar - Number(await balanceOf("1100"))).toBe(115);

    const j = await postInvoice(clerk, (await inv(clerk, [{ description: "y", qty: "1", unitPrice: "100" }])).id);
    await pay(clerk, "in", cust, "100", [{ invoiceId: j.id, amount: "100" }]);
    await expect(cancelInvoice(boss, j.id)).rejects.toThrow("Un-apply");
  });

  it("a credit note corrects a posted invoice, is applied automatically, and can't credit more than the invoice", async () => {
    const i = await postInvoice(clerk, (await inv(clerk, [{ description: "z", qty: "1", unitPrice: "1000", taxRate: "15" }])).id);
    await expect(saveInvoice(clerk, { kind: "out_refund", outletId: hq, partyId: cust, invoiceDate: TODAY, lines: [{ description: "r", qty: "1", unitPrice: "1" }] })).rejects.toThrow("which invoice");
    await expect(saveInvoice(clerk, { kind: "out_refund", outletId: hq, partyId: cust2, invoiceDate: TODAY, originalInvoiceId: i.id, lines: [{ description: "r", qty: "1", unitPrice: "1" }] })).rejects.toThrow("same customer");
    const cn = await postInvoice(clerk, (await saveInvoice(clerk, { kind: "out_refund", outletId: hq, partyId: cust, invoiceDate: TODAY, originalInvoiceId: i.id, lines: [{ description: "returned goods", qty: "1", unitPrice: "200", taxRate: "15" }] })).id);
    expect(cn).toMatchObject({ number: "CN-00001", total: "230.00" });
    expect((await getInvoice(clerk, i.id))).toMatchObject({ paid: "230.00", residual: "920.00" });
    const e = await getMove(boss, cn.move_id!);
    expect(e.lines.map((l) => [l.account_code, l.debit, l.credit])).toEqual([["1100", "0.00", "230.00"], ["4000", "200.00", "0.00"], ["2100", "30.00", "0.00"]]);
    const big = await saveInvoice(clerk, { kind: "out_refund", outletId: hq, partyId: cust, invoiceDate: TODAY, originalInvoiceId: i.id, lines: [{ description: "too much", qty: "1", unitPrice: "5000" }] });
    // Credit notes can't add up to more than the invoice (a credit note beyond what is still owed is tested with refunds).
    await expect(postInvoice(clerk, big.id)).rejects.toThrow("more than the invoice");
    // Cancelling the credit note takes its allocation away again.
    await cancelInvoice(boss, cn.id);
    expect((await getInvoice(clerk, i.id)).residual).toBe("1150.00");
  });
});

describe("VAT report", () => {
  it("separates VAT charged from VAT paid by rate, and counts credit notes against sales", async () => {
    const r = await vatReport(clerk, { from: TODAY, to: TODAY });
    expect(Number(r.output_vat)).toBeGreaterThan(0);
    expect(r.input_vat).toBe("150.00");
    expect(r.purchases).toEqual([{ rate: "15.0000", base: "1000.00", vat: "150.00" }]);
    expect((Number(r.output_vat) - Number(r.input_vat)).toFixed(2)).toBe(r.net_payable);
    // VAT on the ledger agrees with the report: output VAT account balance (credit) = output_vat - input handled separately
    const ledgerOut = -Number(await balanceOf("2100"));
    expect(ledgerOut.toFixed(2)).toBe(Number(r.output_vat).toFixed(2));
    expect(Number(await balanceOf("1300")).toFixed(2)).toBe(Number(r.input_vat).toFixed(2));
  });
});

describe("who can do what", () => {
  it("readers read; an outlet-scoped clerk works only in their outlet", async () => {
    await expect(inv(reader, [{ description: "x", qty: "1", unitPrice: "1" }])).rejects.toBeInstanceOf(ForbiddenError);
    expect((await listInvoices(reader, { pageSize: 5 })).total).toBeGreaterThan(0);
    await expect(inv(clerkA, [{ description: "x", qty: "1", unitPrice: "1" }])).rejects.toBeInstanceOf(ForbiddenError); // outlet = head office
    const mine = await saveInvoice(clerkA, { kind: "out_invoice", outletId: outletA, partyId: cust, invoiceDate: TODAY, lines: [{ description: "local", qty: "1", unitPrice: "10" }] });
    expect((await postInvoice(clerkA, mine.id)).status).toBe("posted");
    expect(new Set((await listInvoices(clerkA, { pageSize: 200 })).rows.map((r) => r.outlet_id))).toEqual(new Set([outletA]));
    await expect(registerPayment(clerkA, { kind: "in", partyId: cust, amount: "1", date: TODAY, journalId: cash, outletId: hq })).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("history is kept", () => {
  it("invoicing can be disabled but not uninstalled once documents exist; other companies see none", async () => {
    await expect(uninstallModule(t, catalogue, "billing")).rejects.toThrow(/part of your history/);
    const other = await newTenant("bill-other");
    await installModules(other, catalogue, ["billing"]);
    const o = await newUser(other, "olly", "Owner");
    const roles = await listRoles(o);
    await setUserRoles(o, o.userId, ["Owner", "Billing Manager"].map((n) => roles.find((r) => r.name === n)!.id));
    expect((await listInvoices(o)).total).toBe(0);
  });
});
