import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getMove, listAccounts, listJournals, updateJournal } from "../modules/accounting/service";
import { importStatement, listStatementLines, matchLine } from "../modules/accounting/bank";
import { draftCreditNote, getInvoice, getPayment, invoiceSummary, listInvoices, listPayments, postInvoice, registerPayment, saveInvoice, vatReport } from "../modules/billing/service";
import { createParty } from "../modules/contacts/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { rootOutletId } from "../src/platform/org/outlets";
import type { Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let t: string;
let boss: Ctx, sam: Ctx;
let hq: string, cust: string, supp: string;
const Y = String(new Date().getUTCFullYear() - 1);

beforeAll(async () => {
  await freshDb();
  t = await newTenant("salesperson");
  await installModules(t, catalogue, ["billing"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Chief Accountant", "Contacts Manager", "Billing Manager"].map(id));
  sam = await newUser(t, "sam");
  await setUserRoles(boss, sam.userId, [id("Billing Manager")]);
  hq = await withTenant(t, rootOutletId);
  cust = (await createParty(boss, { name: "Rose Cafe", isCustomer: true })).id;
  supp = (await createParty(boss, { name: "Late Supplier", isSupplier: true })).id;
});
afterAll(closePools);

const line = [{ description: "Goods", qty: "1", unitPrice: "100", taxRate: "15" }];

describe("salesperson", () => {
  it("is the person writing a customer invoice unless another is named, carries to its credit note, and groups the list", async () => {
    const mine = await saveInvoice(boss, { kind: "out_invoice", outletId: hq, partyId: cust, invoiceDate: `${Y}-06-01`, lines: line });
    expect(mine.salesperson_id).toBe(boss.userId);
    const sams = await postInvoice(boss, (await saveInvoice(boss, { kind: "out_invoice", outletId: hq, partyId: cust, invoiceDate: `${Y}-06-02`, salespersonId: sam.userId, lines: line })).id);
    expect((await getInvoice(boss, sams.id)).salesperson_name).toBe("sam");
    expect((await draftCreditNote(boss, sams.id, { date: `${Y}-06-03` })).salesperson_id).toBe(sam.userId);
    const bill = await saveInvoice(boss, { kind: "in_bill", outletId: hq, partyId: supp, invoiceDate: `${Y}-06-01`, salespersonId: sam.userId, lines: line });
    expect(bill.salesperson_id).toBeNull(); // bills have no salesperson
    // Re-saving a draft without naming anyone keeps its salesperson.
    const draft = await saveInvoice(sam, { kind: "out_invoice", outletId: hq, partyId: cust, invoiceDate: `${Y}-06-04`, lines: line });
    expect((await saveInvoice(boss, { id: draft.id, kind: "out_invoice", outletId: hq, partyId: cust, invoiceDate: `${Y}-06-04`, lines: line })).salesperson_id).toBe(sam.userId);
    // Sam leaves: what sam sold can still be credited, and keeps sam as its salesperson.
    await withTenant(t, (tx) => tx.query("UPDATE app_user SET is_active = false WHERE id = $1", [sam.userId]));
    const late = await postInvoice(boss, draft.id);
    expect((await draftCreditNote(boss, late.id, { date: `${Y}-06-05` })).salesperson_id).toBe(sam.userId);

    expect((await listInvoices(boss, { salesperson: ["sam"] })).rows.map((r) => r.kind).sort()).toEqual(["out_invoice", "out_invoice", "out_refund", "out_refund"]);
    const groups = await invoiceSummary(boss, { kinds: ["out_invoice"], groupBy: "salesperson" });
    expect(groups.map((g) => [g.key, g.count]).sort()).toEqual([["boss", 1], ["sam", 2]]);
  });
});

describe("accounting date", () => {
  it("dates the ledger entry and the VAT, while the bill keeps its own date", async () => {
    await expect(saveInvoice(boss, { kind: "in_bill", outletId: hq, partyId: supp, invoiceDate: `${Y}-03-31`, accountingDate: `${Y}-03-01`, lines: line })).rejects.toThrow(/before the invoice date/);
    const d = await saveInvoice(boss, { kind: "in_bill", outletId: hq, partyId: supp, invoiceDate: `${Y}-03-31`, accountingDate: `${Y}-04-15`, lines: line });
    const b = await postInvoice(boss, d.id);
    expect(b.invoice_date).toBe(`${Y}-03-31`);
    expect((await getMove(boss, b.move_id!)).move_date).toBe(`${Y}-04-15`);
    expect((await vatReport(boss, { from: `${Y}-03-01`, to: `${Y}-03-31` })).input_vat).toBe("0");
    expect((await vatReport(boss, { from: `${Y}-04-01`, to: `${Y}-04-30` })).input_vat).toBe("15.00");
    // The same date as the invoice is stored as no separate date.
    expect((await saveInvoice(boss, { kind: "in_bill", outletId: hq, partyId: supp, invoiceDate: `${Y}-05-01`, accountingDate: `${Y}-05-01`, lines: line })).accounting_date).toBeNull();
  });
});

describe("reconciled payments", () => {
  it("shows a payment as reconciled once its bank line is matched to the statement", async () => {
    const bankJournal = (await listJournals(boss)).find((j) => j.code === "BNK")!.id;
    const bankAccount = (await listAccounts(boss)).find((a) => a.subtype === "bank")!.id;
    const p = await registerPayment(boss, { kind: "in", partyId: cust, amount: "77.00", date: `${Y}-07-01`, journalId: bankJournal, outletId: hq, allocations: [], autoApply: false });
    expect((await getPayment(boss, p.id)).reconciled).toBe(false);
    expect((await listPayments(boss, { reconciled: ["no"] })).rows.map((r) => r.id)).toContain(p.id);
    await importStatement(boss, bankAccount, ["date,description,amount,reference", `${Y}-07-02,Rose Cafe deposit,77.00,`].join("\n"));
    const stmt = (await listStatementLines(boss, bankAccount, "open")).find((l) => l.amount === "77.00")!;
    const ledgerLine = (await getMove(boss, p.move_id)).lines.find((l) => l.account_id === bankAccount)!;
    await matchLine(boss, stmt.id, ledgerLine.id);
    expect((await getPayment(boss, p.id)).reconciled).toBe(true);
    expect((await listPayments(boss, { reconciled: ["yes"] })).rows.map((r) => r.id)).toEqual([p.id]);
  });
});

describe("journal default accounts", () => {
  it("sends invoice lines without an account to the sales journal's own income account", async () => {
    const accounts = await listAccounts(boss);
    const storage = accounts.find((a) => a.code === "4100")!; // another income account
    const sal = (await listJournals(boss)).find((j) => j.code === "SAL")!;
    await expect(updateJournal(boss, sal.id, { defaultAccountId: accounts.find((a) => a.type === "expense")!.id })).rejects.toThrow(/income account/);
    await updateJournal(boss, sal.id, { defaultAccountId: storage.id });
    const inv = await getInvoice(boss, (await saveInvoice(boss, { kind: "out_invoice", outletId: hq, partyId: cust, invoiceDate: `${Y}-08-01`, lines: line })).id);
    expect(inv.lines[0]!.account_id).toBe(storage.id);
    await updateJournal(boss, sal.id, { defaultAccountId: null });
    const back = await getInvoice(boss, (await saveInvoice(boss, { kind: "out_invoice", outletId: hq, partyId: cust, invoiceDate: `${Y}-08-02`, lines: line })).id);
    expect(back.lines[0]!.account_id).toBe(accounts.find((a) => a.code === "4000")!.id);
  });
});
