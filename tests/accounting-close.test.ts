import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createParty } from "../modules/contacts/service";
import { closeFiscalYear, listYearCloses } from "../modules/accounting/extras";
import { balanceSheet, getLockDate, listAccounts, listJournals, postMove, profitAndLoss, saveDraftMove, trialBalance, type Account } from "../modules/accounting/service";
import { assignFiscalPosition, createFiscalPosition, getInvoice, listFiscalPositions, listPayments, postInvoice, registerBatchPayments, saveInvoice } from "../modules/billing/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { rootOutletId } from "../src/platform/org/outlets";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let t: string, hq: string, gen: string, bank: string;
let boss: Ctx, clerk: Ctx;
let acc: Record<string, Account>;
const post = async (date: string, lines: [string, string, string][]) =>
  postMove(boss, (await saveDraftMove(boss, { journalId: gen, outletId: hq, date, lines: lines.map(([a, d, c]) => ({ accountId: acc[a]!.id, debit: d, credit: c })) })).id);

beforeAll(async () => {
  await freshDb();
  t = await newTenant("close");
  await installModules(t, catalogue, ["accounting", "billing"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  await setUserRoles(boss, boss.userId, ["Owner", "Chief Accountant", "Billing Manager", "Contacts Manager"].map((n) => roles.find((r) => r.name === n)!.id));
  clerk = await newUser(t, "cle");
  await setUserRoles(boss, clerk.userId, [roles.find((r) => r.name === "Accountant")!.id]);
  hq = await withTenant(t, rootOutletId);
  acc = Object.fromEntries((await listAccounts(boss)).map((a) => [a.code, a]));
  const js = await listJournals(boss);
  gen = js.find((j) => j.code === "GEN")!.id;
  bank = js.find((j) => j.code === "BNK")!.id;
});
afterAll(closePools);

describe("year-end closing", () => {
  it("moves the year's profit to retained earnings, keeps the P&L readable, and balances", async () => {
    await post("2024-03-01", [["1010", "1000.00", "0.00"], ["4000", "0.00", "1000.00"]]);
    await post("2024-06-01", [["5500", "300.00", "0.00"], ["1010", "0.00", "300.00"]]);
    await post("2025-02-01", [["1010", "50.00", "0.00"], ["4000", "0.00", "50.00"]]);
    await expect(closeFiscalYear(clerk, { yearEnd: "2024-12-31" })).rejects.toBeInstanceOf(ForbiddenError);
    const r = await closeFiscalYear(boss, { yearEnd: "2024-12-31", lockBooks: true });
    expect(r.profit).toBe("700.00");
    expect(await getLockDate(boss)).toBe("2024-12-31");
    const pl = await profitAndLoss(boss, { from: "2024-01-01", to: "2024-12-31" });
    expect(pl.profit).toBe("700.00"); // the closing entry doesn't erase what happened
    const bs = await balanceSheet(boss, "2025-12-31");
    expect(bs.equity.find((e) => e.name === "Retained earnings")?.amount).toBe("700.00");
    expect(bs.current_earnings).toBe("50.00");
    expect(bs.total_assets).toBe(bs.total_liabilities_and_equity);
    const tb = await trialBalance(boss);
    expect(tb.total_debit).toBe(tb.total_credit);
    expect((await listYearCloses(boss))[0]).toMatchObject({ year_end: "2024-12-31", profit: "700.00" });
  });
  it("can't close twice, out of order, or a year that hasn't ended", async () => {
    await expect(closeFiscalYear(boss, { yearEnd: "2024-12-31" })).rejects.toThrow(/already closed/);
    await expect(closeFiscalYear(boss, { yearEnd: "2026-06-30" })).rejects.toThrow(/next year to close ends on 2025-12-31/);
    await expect(closeFiscalYear(boss, { yearEnd: "2999-12-31" })).rejects.toThrow(/hasn't ended/);
  });
});

describe("fiscal positions", () => {
  it("swap the tax rate on a customer's invoice", async () => {
    const exporter = (await createParty(boss, { name: "Export Co", isCustomer: true })).id;
    const local = (await createParty(boss, { name: "Local Co", isCustomer: true })).id;
    await createFiscalPosition(boss, { name: "Export 0%", mappings: [{ from: "15", to: "0" }] });
    const pos = (await listFiscalPositions(boss))[0]!;
    await assignFiscalPosition(boss, exporter, pos.id);
    const mk = async (party: string) => getInvoice(boss, (await saveInvoice(boss, { kind: "out_invoice", outletId: hq, partyId: party, invoiceDate: "2026-01-10", lines: [{ description: "Goods", qty: "1", unitPrice: "100", taxRate: "15" }] })).id);
    expect((await mk(exporter)).tax_total).toBe("0.00");
    expect((await mk(local)).tax_total).toBe("15.00");
  });
});

describe("tax-included prices", () => {
  it("works out the net price from a price that already contains the tax", async () => {
    const c = (await createParty(boss, { name: "Walk-in", isCustomer: true })).id;
    const inv = await getInvoice(boss, (await saveInvoice(boss, { kind: "out_invoice", outletId: hq, partyId: c, invoiceDate: "2026-01-10", lines: [{ description: "Gross", qty: "1", unitPrice: "115", taxRate: "15", priceIncludesTax: true }] })).id);
    expect([inv.subtotal, inv.tax_total, inv.total]).toEqual(["100.00", "15.00", "115.00"]);
  });
});

describe("batch payments", () => {
  it("pays several invoices for several suppliers at once, atomically", async () => {
    const a = (await createParty(boss, { name: "Supplier A", isSupplier: true })).id;
    const b = (await createParty(boss, { name: "Supplier B", isSupplier: true })).id;
    const bill = async (party: string, amount: string) => (await postInvoice(boss, (await saveInvoice(boss, { kind: "in_bill", outletId: hq, partyId: party, invoiceDate: "2026-01-05", lines: [{ description: "Supplies", qty: "1", unitPrice: amount, taxRate: "0" }] })).id)).id;
    const [b1, b2, b3] = [await bill(a, "100"), await bill(a, "50"), await bill(b, "80")];
    const r = await registerBatchPayments(boss, { kind: "out", date: "2026-02-01", journalId: bank, outletId: hq, invoiceIds: [b1, b2, b3] });
    expect(r).toEqual({ payments: 2, total: "230.00" });
    for (const id of [b1, b2, b3]) expect(Number((await getInvoice(boss, id)).residual)).toBe(0);
    expect((await listPayments(boss, { kind: "out" })).total).toBe(2);
    // a paid invoice can't be paid again, and nothing is left half-done
    await expect(registerBatchPayments(boss, { kind: "out", date: "2026-02-02", journalId: bank, outletId: hq, invoiceIds: [b1, await bill(b, "10")] })).rejects.toThrow(/already fully paid/);
    expect((await listPayments(boss, { kind: "out" })).total).toBe(2);
  });
});
