import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAccount, createJournal, getMove, journalCards, saveDraftMove, listJournals, postMove, listAccounts, updateJournal } from "../modules/accounting/service";
import { agedBalances, auditTrail, getPayment, invoiceAnalysis, listPayments, paymentSummary, postInvoice, registerPayment, saveInvoice } from "../modules/billing/service";
import { createParty } from "../modules/contacts/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { rootOutletId } from "../src/platform/org/outlets";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let t: string;
let boss: Ctx, clerk: Ctx;
let hq: string, bank: string, cust: string, supp: string;
const TODAY = new Date().toISOString().slice(0, 10);

const postedInvoice = async (kind: "out_invoice" | "in_bill", partyId: string, price: string) => {
  const i = await saveInvoice(boss, { kind, outletId: hq, partyId, invoiceDate: TODAY, ref: kind === "in_bill" ? `B-${price}` : undefined, lines: [{ description: "Work", qty: "1", unitPrice: price }] });
  return postInvoice(boss, i.id);
};

beforeAll(async () => {
  await freshDb();
  t = await newTenant("payaudit");
  await installModules(t, catalogue, ["billing"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Chief Accountant", "Contacts Manager", "Billing Manager"].map(id));
  clerk = await newUser(t, "cleo");
  await setUserRoles(boss, clerk.userId, [id("Billing Clerk")]);
  hq = await withTenant(t, rootOutletId);
  bank = (await listJournals(boss)).find((j) => j.code === "BNK")!.id;
  cust = (await createParty(boss, { name: "Star Kebab", isCustomer: true })).id;
  supp = (await createParty(boss, { name: "Frost Imports", isSupplier: true })).id;
});
afterAll(closePools);

describe("payments list", () => {
  it("filters by side and by how much is applied, and adds up in the database", async () => {
    const inv = await postedInvoice("out_invoice", cust, "100");
    const full = await registerPayment(boss, { kind: "in", partyId: cust, amount: "100.00", date: TODAY, journalId: bank, outletId: hq, allocations: [{ invoiceId: inv.id, amount: "100.00" }] });
    const advance = await registerPayment(boss, { kind: "in", partyId: cust, amount: "40.00", date: TODAY, journalId: bank, outletId: hq, ref: "ADV-1" });
    const bill = await postedInvoice("in_bill", supp, "70");
    const out = await registerPayment(boss, { kind: "out", partyId: supp, amount: "70.00", date: TODAY, journalId: bank, outletId: hq, allocations: [{ invoiceId: bill.id, amount: "70.00" }] });

    const ins = (await listPayments(boss, { kinds: ["in"] })).rows.map((p) => p.id);
    expect(ins).toEqual(expect.arrayContaining([full.id, advance.id]));
    expect(ins).not.toContain(out.id);
    expect((await listPayments(boss, { applied: ["open"] })).rows.map((p) => p.id)).toEqual([advance.id]);
    expect((await listPayments(boss, { applied: ["matched"] })).rows.map((p) => p.id).sort()).toEqual([full.id, out.id].sort());
    expect((await listPayments(boss, { reference: ["ADV"] })).rows.map((p) => p.id)).toEqual([advance.id]);

    const [all] = await paymentSummary(boss, { kinds: ["in"] });
    expect(all).toMatchObject({ count: 2, amount: "140.00", unallocated: "40.00" });
    const byPartner = await paymentSummary(boss, { groupBy: "partner" });
    expect(byPartner.find((x) => x.key === "Frost Imports")).toMatchObject({ count: 1, amount: "70.00" });
  });

  it("shows one payment with the invoices it settles", async () => {
    const inv = await postedInvoice("out_invoice", cust, "55");
    const p = await registerPayment(boss, { kind: "in", partyId: cust, amount: "55.00", date: TODAY, journalId: bank, outletId: hq, allocations: [{ invoiceId: inv.id, amount: "55.00" }] });
    const view = await getPayment(boss, p.id);
    expect(view).toMatchObject({ number: p.number, party_name: "Star Kebab", unallocated: "0.00" });
    expect(view.applied).toEqual([expect.objectContaining({ invoice_id: inv.id, number: inv.number, amount: "55.00" })]);
  });
});

describe("audit trail", () => {
  it("lists postings of invoices and journal entries for accounting managers only", async () => {
    const inv = await postedInvoice("out_invoice", cust, "12");
    const accounts = await listAccounts(boss);
    const misc = (await listJournals(boss)).find((j) => j.kind === "general")!;
    const cashAcc = accounts.find((a) => a.code === "1010")!;
    const equity = accounts.find((a) => a.type === "equity")!;
    const move = await saveDraftMove(boss, { journalId: misc.id, outletId: hq, date: TODAY, lines: [{ accountId: cashAcc.id, debit: "5" }, { accountId: equity.id, credit: "5" }] });
    const posted = await postMove(boss, move.id);

    const { rows } = await auditTrail(boss, { actions: ["post"] });
    expect(rows).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "invoice", record_id: inv.id, label: inv.number, action: "post" }),
      expect.objectContaining({ kind: "entry", record_id: move.id, label: posted.number, action: "post" }),
    ]));
    expect((await auditTrail(boss, { kinds: ["entry"], actions: ["post"] })).rows.every((r) => r.kind === "entry")).toBe(true);
    expect((await auditTrail(boss, { label: [inv.number!] })).rows.every((r) => r.label === inv.number)).toBe(true);
    await expect(auditTrail(clerk)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("aged balances", () => {
  it("adds up every column", async () => {
    const r = await agedBalances(boss, "receivable", TODAY);
    const sum = (k: "current" | "unapplied" | "total") => r.rows.reduce((a, x) => a + Math.round(Number(x[k]) * 100), 0) / 100;
    expect(Number(r.totals.current)).toBe(sum("current"));
    expect(Number(r.totals.unapplied)).toBe(sum("unapplied"));
    expect(r.totals.total).toBe(r.total);
  });
});

describe("journals with their own account", () => {
  it("posts payments through the journal's own bank account and shows its balance on the card", async () => {
    const second = await createAccount(boss, { code: "1012", name: "Second bank", type: "asset", subtype: "bank" });
    const j = await createJournal(boss, { code: "BNK2", name: "Second bank", kind: "bank", defaultAccountId: second.id, bankAccount: "0012-345" });
    expect(j).toMatchObject({ default_account_id: second.id, bank_account: "0012-345" });
    const mainBefore = (await journalCards(boss)).find((c) => c.code === "BNK")!.balance;
    const inv = await postedInvoice("out_invoice", cust, "80");
    const p = await registerPayment(boss, { kind: "in", partyId: cust, amount: "80.00", date: TODAY, journalId: j.id, outletId: hq, allocations: [{ invoiceId: inv.id, amount: "80.00" }] });
    const move = await getMove(boss, p.move_id);
    expect(move.lines.find((l) => Number(l.debit) > 0)!.account_id).toBe(second.id);
    const cards = await journalCards(boss);
    expect(cards.find((c) => c.id === j.id)!.balance).toBe("80.00");
    // The main bank journal keeps the company's bank account and doesn't count the second bank.
    expect(cards.find((c) => c.code === "BNK")!.balance).toBe(mainBefore);
  });

  it("refuses an account of the wrong type, accounts on miscellaneous journals, and changes by non-managers", async () => {
    const cash = (await listAccounts(boss)).find((a) => a.subtype === "cash")!;
    await expect(createJournal(boss, { code: "BNK3", name: "Wrong", kind: "bank", defaultAccountId: cash.id })).rejects.toThrow(/type bank/);
    // Only SAL and PUR carry a default account (an income or expense account for invoice lines that name none).
    await expect(createJournal(boss, { code: "SAL2", name: "Shop", kind: "sales", defaultAccountId: cash.id })).rejects.toThrow(/Only the main sales and purchase journals/);
    await expect(createJournal(boss, { code: "GEN2", name: "Misc", kind: "general", defaultAccountId: cash.id })).rejects.toThrow(/Miscellaneous journals/);
    const csh = (await listJournals(boss)).find((x) => x.code === "CSH")!;
    expect((await updateJournal(boss, csh.id, { defaultAccountId: cash.id })).default_account_id).toBe(cash.id);
    expect((await updateJournal(boss, csh.id, { defaultAccountId: "" })).default_account_id).toBeNull();
    // The system books to CSH by code, so it can't be archived; a journal of the company's own can, and leaves the pickers.
    await expect(updateJournal(boss, csh.id, { isActive: false })).rejects.toThrow(/can't be archived/);
    const petty = await createJournal(boss, { code: "PETTY", name: "Petty cash", kind: "cash" });
    expect((await updateJournal(boss, petty.id, { isActive: false })).is_active).toBe(false);
    expect((await listJournals(boss)).map((x) => x.id)).not.toContain(petty.id);
    expect((await listJournals(boss, { includeArchived: true })).map((x) => x.id)).toContain(petty.id);
    await expect(updateJournal(clerk, csh.id, { name: "Petty" })).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("invoice analysis", () => {
  it("adds up lines by two dimensions with totals, counting credit notes as negative", async () => {
    const buyer = (await createParty(boss, { name: "Pivot Pantry", isCustomer: true })).id;
    const a = await postedInvoice("out_invoice", buyer, "300");
    await postedInvoice("out_invoice", buyer, "200");
    const cn = await saveInvoice(boss, { kind: "out_refund", outletId: hq, partyId: buyer, invoiceDate: TODAY, originalInvoiceId: a.id, lines: [{ description: "Returned", qty: "2", unitPrice: "50" }] });
    await postInvoice(boss, cn.id);
    const cells = await invoiceAnalysis(boss, { kinds: ["out_invoice", "out_refund"], statuses: ["posted"], partner: ["Pivot Pantry"], rows: "partner", cols: "kind" });
    const at = (row: string | null, col: string | null) => cells.find((c) => c.row === row && c.col === col);
    expect(at("Pivot Pantry", "out_invoice")).toMatchObject({ count: 2, total: "500.00" });
    expect(at("Pivot Pantry", "out_refund")).toMatchObject({ count: 1, total: "-100.00" });
    expect(at("Pivot Pantry", null)!.total).toBe("400.00");
    expect(at(null, null)!.total).toBe("400.00");
    const qty = await invoiceAnalysis(boss, { kinds: ["out_invoice", "out_refund"], partner: ["Pivot Pantry"], rows: "partner", cols: "month", measure: "qty" });
    expect(qty.find((c) => c.row === null && c.col === null)!.total).toBe("0.00"); // 1 + 1 - 2
  });
});
