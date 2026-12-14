import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listJournals } from "../modules/accounting/service";
import { financeDashboard } from "../modules/billing/dashboard";
import { customerStatement } from "../modules/billing/statement";
import { agedBalances, applyCredits, cancelInvoice, cancelPayment, draftCreditNote, getInvoice, getPayment, listPayments, paymentSummary, refundCredit, unallocate, useCredit, invoiceRelated, invoiceSummary, listInvoices, postInvoice, registerPayment, saveInvoice, sendInvoice } from "../modules/billing/service";
import { createParty } from "../modules/contacts/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { rootOutletId } from "../src/platform/org/outlets";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let t: string;
let boss: Ctx, reader: Ctx;
let hq: string, bank: string, cust: string, mute: string;
const TODAY = new Date().toISOString().slice(0, 10);

const invoice = async (partyId: string, qty: string, price: string) => {
  const i = await saveInvoice(boss, { kind: "out_invoice", outletId: hq, partyId, invoiceDate: TODAY, lines: [{ description: "Catering", qty, unitPrice: price, taxRate: "15" }] });
  return postInvoice(boss, i.id);
};
const pay = (invoiceId: string, partyId: string, amount: string) =>
  registerPayment(boss, { kind: "in", partyId, amount, date: TODAY, journalId: bank, outletId: hq, allocations: [{ invoiceId, amount }] });

beforeAll(async () => {
  await freshDb();
  t = await newTenant("sendcn");
  await installModules(t, catalogue, ["billing"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Chief Accountant", "Contacts Manager", "Billing Manager"].map(id));
  reader = await newUser(t, "rae");
  await setUserRoles(boss, reader.userId, [id("Invoicing Reader")]);
  hq = await withTenant(t, rootOutletId);
  bank = (await listJournals(boss)).find((j) => j.code === "BNK")!.id;
  cust = (await createParty(boss, { name: "Star Kebab", isCustomer: true, email: "accounts@starkebab.test" })).id;
  mute = (await createParty(boss, { name: "No Mail Ltd", isCustomer: true })).id;
});
afterAll(closePools);

describe("sending an invoice", () => {
  it("emails the customer, records the send and drops it from Not sent", async () => {
    const inv = await invoice(cust, "2", "100");
    expect((await listInvoices(boss, { notSent: true })).rows.map((r) => r.id)).toContain(inv.id);
    expect(await sendInvoice(boss, inv.id, { message: "Thanks for the order." })).toEqual({ to: "accounts@starkebab.test" });
    const mail = (await withTenant(t, (tx) => tx.query("SELECT to_email, subject, body FROM outbox ORDER BY created_at DESC LIMIT 1"))).rows[0];
    expect(mail.to_email).toBe("accounts@starkebab.test");
    expect(mail.subject).toContain(inv.number);
    expect(mail.body).toContain("Thanks for the order.");
    expect(mail.body).toContain("230.00");
    const rel = await invoiceRelated(boss, inv.id);
    expect(rel.sends).toHaveLength(1);
    const row = (await listInvoices(boss, {})).rows.find((r) => r.id === inv.id)!;
    expect(row.sent_at).not.toBeNull();
    expect((await listInvoices(boss, { notSent: true })).rows.map((r) => r.id)).not.toContain(inv.id);
  });

  it("refuses drafts, contacts with no address, and people who may only read", async () => {
    const draft = await saveInvoice(boss, { kind: "out_invoice", outletId: hq, partyId: cust, invoiceDate: TODAY, lines: [{ description: "x", qty: "1", unitPrice: "10" }] });
    await expect(sendInvoice(boss, draft.id)).rejects.toThrow(/Post it first/);
    const noMail = await invoice(mute, "1", "10");
    await expect(sendInvoice(boss, noMail.id)).rejects.toThrow(/no email address/);
    expect((await sendInvoice(boss, noMail.id, { to: "Pay@NoMail.test" })).to).toBe("pay@nomail.test");
    await expect(sendInvoice(reader, noMail.id)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("payment status filters and totals", () => {
  it("tells not paid, partly paid and paid apart, and adds up in the database", async () => {
    const a = await invoice(cust, "1", "100"); // 115.00
    const b = await invoice(cust, "1", "200"); // 230.00
    await pay(b.id, cust, "30.00");
    const c = await invoice(cust, "1", "40"); // 46.00
    await pay(c.id, cust, "46.00");
    const ids = [a.id, b.id, c.id];
    const states = Object.fromEntries((await listInvoices(boss, { pageSize: 200 })).rows.filter((r) => ids.includes(r.id)).map((r) => [r.id, r.pay_state]));
    expect(states).toEqual({ [a.id]: "not_paid", [b.id]: "partial", [c.id]: "paid" });
    const partial = (await listInvoices(boss, { pay: ["partial"], pageSize: 200 })).rows.map((r) => r.id);
    expect(partial).toContain(b.id);
    expect(partial).not.toContain(a.id);
    const paidOrPartial = (await listInvoices(boss, { pay: ["partial", "paid"], pageSize: 200 })).rows.map((r) => r.id);
    expect(paidOrPartial).toEqual(expect.arrayContaining([b.id, c.id]));
    expect(paidOrPartial).not.toContain(a.id);

    const [all] = await invoiceSummary(boss, { number: [a.number!] });
    expect(all).toMatchObject({ key: null, count: 1, subtotal: "100.00", tax: "15.00", total: "115.00", residual: "115.00" });
    const byState = await invoiceSummary(boss, { partyId: cust, groupBy: "pay_state" });
    expect(byState.find((x) => x.key === "partial")).toMatchObject({ count: 1, residual: "200.00" });
  });
});

describe("credit notes from an invoice", () => {
  it("drafts a credit note with the same lines that settles the invoice when posted", async () => {
    const today = new Date().toISOString().slice(0, 10);
    const agedOf = async () => (await agedBalances(boss, "receivable", today)).rows.find((r) => r.party_id === cust)?.total ?? "0.00";
    const before = await financeDashboard(boss);
    const agedBefore = await agedOf();
    const inv = await invoice(cust, "3", "50"); // 172.50
    const cn = await draftCreditNote(boss, inv.id, { reason: "Goods returned" });
    expect(cn).toMatchObject({ kind: "out_refund", status: "draft", original_invoice_id: inv.id, total: "172.50" });
    expect(cn.note).toContain("Goods returned");
    await postInvoice(boss, cn.id);
    expect((await getInvoice(boss, inv.id)).residual).toBe("0.00");
    expect((await invoiceRelated(boss, inv.id)).corrections.map((x) => x.id)).toEqual([cn.id]);
    // The credit note is used up by what it settled, so it shows as paid and drops out of To pay.
    expect((await getInvoice(boss, cn.id)).residual).toBe("0.00");
    expect((await listInvoices(boss, { pageSize: 200 })).rows.find((r) => r.id === cn.id)!.pay_state).toBe("paid");
    expect((await listInvoices(boss, { pay: ["unpaid"], pageSize: 200 })).rows.map((r) => r.id)).not.toContain(cn.id);
    // Credit notes count against the totals.
    const [sum] = await invoiceSummary(boss, { number: [inv.number!, (await getInvoice(boss, cn.id)).number!] });
    expect(sum!.total).toBe("0.00");
    // Neither document is still open anywhere: not on the dashboard card, not in aged balances.
    const after = await financeDashboard(boss);
    expect(after.sales.open).toEqual(before.sales.open);
    expect(await agedOf()).toBe(agedBefore);
  });

  it("keeps what a credit note carries beyond the amount owed as credit, used on another invoice or paid back", async () => {
    const buyer = (await createParty(boss, { name: "Credit Cafe", isCustomer: true })).id;
    const agedOf = async () => (await agedBalances(boss, "receivable", TODAY)).rows.find((r) => r.party_id === buyer);
    const inv = await invoice(buyer, "1", "100"); // 115.00
    await pay(inv.id, buyer, "15.00");
    const full = await draftCreditNote(boss, inv.id);
    await postInvoice(boss, full.id);
    expect((await getInvoice(boss, inv.id)).residual).toBe("0.00");
    expect((await getInvoice(boss, full.id)).residual).toBe("15.00"); // the 15 already paid is now credit
    expect((await agedOf())!.unapplied).toBe("-15.00");

    // Use 10 of it on a new invoice; un-applying gives it back; then use it again.
    const next = await invoice(buyer, "1", "100");
    expect(await useCredit(boss, { creditNoteId: full.id, invoiceId: next.id, amount: "10" })).toBe("10.00");
    expect((await getInvoice(boss, next.id)).residual).toBe("105.00");
    const used = (await getInvoice(boss, full.id)).allocations.find((a) => a.invoice_id === next.id)!;
    expect(used).toMatchObject({ other_kind: "invoice", other_id: next.id, correction: false, from_number: next.number });
    // The allocation on the invoice it corrects can't be un-applied; the one on another invoice can.
    const own = (await getInvoice(boss, full.id)).allocations.find((a) => a.invoice_id === inv.id)!;
    expect(own.correction).toBe(true);
    await expect(unallocate(boss, own.id)).rejects.toThrow(/stays applied/);
    await unallocate(boss, used.id);
    expect((await getInvoice(boss, full.id)).residual).toBe("15.00");
    await useCredit(boss, { creditNoteId: full.id, invoiceId: next.id, amount: "10" });

    // Pay back the last 5; more than is left is refused, and the credit note can't be cancelled after a refund.
    await expect(refundCredit(boss, { creditNoteId: full.id, journalId: bank, date: TODAY, amount: "6" })).rejects.toThrow(/more than the credit left/);
    const back = await refundCredit(boss, { creditNoteId: full.id, journalId: bank, date: TODAY });
    expect(back).toMatchObject({ kind: "out", partner_type: "customer", amount: "5.00" });
    expect((await getInvoice(boss, full.id)).residual).toBe("0.00");
    expect(await agedOf()).toMatchObject({ unapplied: "0.00", total: "105.00" });
    await expect(cancelInvoice(boss, full.id)).rejects.toThrow(/paid back/);
    // The refund books against the receivable (not the payable) and files under customer payments, counting against them.
    const view = await getPayment(boss, back.id);
    const lines = (await withTenant(t, (tx) => tx.query("SELECT a.subtype, l.debit::text AS debit FROM move_line l JOIN account a ON a.id = l.account_id WHERE l.move_id = $1", [view.move_id]))).rows;
    expect(lines.find((l) => l.subtype === "receivable")!.debit).toBe("5.00");
    expect((await listPayments(boss, { side: "customer", partyId: buyer })).rows.map((r) => r.id)).toContain(back.id);
    expect((await listPayments(boss, { side: "supplier", partyId: buyer })).rows).toHaveLength(0);
    const [sum] = await paymentSummary(boss, { side: "customer", partyId: buyer });
    expect(sum!.amount).toBe("10.00"); // 15 received less 5 paid back
    // A refund can't be un-applied (the money would hang loose); cancelling it gives the credit back to the credit note.
    const refundAlloc = (await getInvoice(boss, full.id)).allocations.find((a) => a.payment_id === back.id)!;
    await expect(unallocate(boss, refundAlloc.id)).rejects.toThrow(/Cancel the refund/);
    await cancelPayment(boss, back.id);
    expect((await getInvoice(boss, full.id)).residual).toBe("5.00");
  });

  it("credits a paid invoice, never beyond its total, and Use credits picks the credit up", async () => {
    const buyer = (await createParty(boss, { name: "Twice Deli", isCustomer: true })).id;
    const two = await invoice(buyer, "1", "100"); // 115.00
    await pay(two.id, buyer, "115.00");
    const d1 = await draftCreditNote(boss, two.id);
    const d2 = await draftCreditNote(boss, two.id);
    await postInvoice(boss, d1.id);
    expect((await getInvoice(boss, d1.id)).residual).toBe("115.00");
    // A second full credit note would credit more than was ever invoiced.
    await expect(postInvoice(boss, d2.id)).rejects.toThrow(/more than the invoice/);

    // Credit left is owed to the customer: its own state, never unpaid or overdue, and not on the dashboard's open card.
    const before = await financeDashboard(boss);
    const row = (await listInvoices(boss, { partyId: buyer, pageSize: 50 })).rows.find((r) => r.id === d1.id)!;
    expect(row.pay_state).toBe("credit");
    expect((await listInvoices(boss, { partyId: buyer, pay: ["unpaid", "overdue", "partial"] })).rows.map((r) => r.id)).not.toContain(d1.id);
    expect((await listInvoices(boss, { partyId: buyer, unpaidOnly: true })).rows).toHaveLength(0);

    const later = await invoice(buyer, "2", "100"); // 230.00
    expect((await financeDashboard(boss)).sales.open.count).toBe(before.sales.open.count + 1);
    expect(await applyCredits(boss, later.id)).toBe("115.00");
    expect((await getInvoice(boss, later.id)).residual).toBe("115.00");
    expect((await getInvoice(boss, d1.id)).residual).toBe("0.00");
  });

  it("puts a refund on the customer's statement as money paid back", async () => {
    const buyer = (await createParty(boss, { name: "Statement Shop", isCustomer: true })).id;
    const inv = await invoice(buyer, "1", "100"); // 115.00
    await pay(inv.id, buyer, "115.00");
    const cn = await draftCreditNote(boss, inv.id);
    await postInvoice(boss, cn.id);
    await refundCredit(boss, { creditNoteId: cn.id, journalId: bank, date: TODAY });
    const st = await customerStatement(boss, buyer, { from: TODAY, to: TODAY });
    expect(st.rows.map((r) => [r.type, r.debit, r.credit])).toEqual([
      ["Invoice", "115.00", "0.00"], ["Payment", "0.00", "115.00"], ["Credit note", "0.00", "115.00"], ["Refund", "115.00", "0.00"],
    ]);
    expect(st.closing).toBe("0.00");
  });

  it("only corrects posted invoices, never a draft or a credit note", async () => {
    const draft = await saveInvoice(boss, { kind: "out_invoice", outletId: hq, partyId: cust, invoiceDate: TODAY, lines: [{ description: "x", qty: "1", unitPrice: "10" }] });
    await expect(draftCreditNote(boss, draft.id)).rejects.toThrow(/posted invoice or bill/);
    const inv = await invoice(cust, "1", "10");
    const cn = await draftCreditNote(boss, inv.id);
    await expect(draftCreditNote(boss, cn.id)).rejects.toThrow(/posted invoice or bill/);
    await expect(draftCreditNote(boss, inv.id, { date: "2000-01-01" })).rejects.toThrow(/before the invoice/);
    await expect(draftCreditNote(reader, inv.id)).rejects.toBeInstanceOf(ForbiddenError);
  });
});
