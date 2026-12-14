import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getMove, listAccounts, listJournals } from "../modules/accounting/service";
import { chequePrint, draftCreditNote, setCashRounding, deleteDraftPayment, getInvoice, getPayment, listDraftPayments, listPayments, markPaymentSent, postDraftPayments, postInvoice, saveDraftPayment, saveInvoice } from "../modules/billing/service";
import { createParty } from "../modules/contacts/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { rootOutletId } from "../src/platform/org/outlets";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let t: string;
let boss: Ctx, reader: Ctx;
let hq: string, bank: string, supp: string;
const Y = String(new Date().getUTCFullYear() - 1);

beforeAll(async () => {
  await freshDb();
  t = await newTenant("paydrafts");
  await installModules(t, catalogue, ["billing"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Chief Accountant", "Contacts Manager", "Billing Manager"].map(id));
  reader = await newUser(t, "rae");
  await setUserRoles(boss, reader.userId, [id("Invoicing Reader")]);
  hq = await withTenant(t, rootOutletId);
  bank = (await listJournals(boss)).find((j) => j.code === "BNK")!.id;
  supp = (await createParty(boss, { name: "Paper Mill", isSupplier: true })).id;
});
afterAll(closePools);

const payInput = (amount: string, extra: Record<string, unknown> = {}) =>
  ({ kind: "out" as const, partyId: supp, amount, date: `${Y}-02-10`, journalId: bank, outletId: hq, autoApply: true, method: "cheque" as const, chequeNumber: "000123", ...extra });

describe("draft payments", () => {
  it("books nothing and numbers nothing until posted, then pays the oldest bills as asked", async () => {
    const bill = await postInvoice(boss, (await saveInvoice(boss, { kind: "in_bill", outletId: hq, partyId: supp, invoiceDate: `${Y}-02-01`, lines: [{ description: "Paper", qty: "1", unitPrice: "100", taxRate: "0" }] })).id);
    await expect(saveDraftPayment(reader, payInput("100.00"))).rejects.toBeInstanceOf(ForbiddenError);
    const d = await saveDraftPayment(boss, payInput("100.00"));
    const throwaway = await saveDraftPayment(boss, payInput("5.00", { method: "transfer" }));
    expect((await listDraftPayments(boss, { kind: "out" })).map((x) => [x.amount, x.method, x.cheque_number])).toEqual([["100.00", "cheque", "000123"], ["5.00", "transfer", null]]);
    expect((await listPayments(boss)).total).toBe(0);
    expect(await listDraftPayments(reader)).toHaveLength(2); // readers see drafts, they just can't make or post them
    expect((await getInvoice(boss, bill.id)).residual).toBe("100.00");

    await deleteDraftPayment(boss, throwaway.id);
    expect(await postDraftPayments(boss, [d.id])).toEqual({ posted: 1 });
    await expect(postDraftPayments(boss, [d.id])).rejects.toThrow(/already posted/);
    expect(await listDraftPayments(boss)).toEqual([]);
    const pays = (await listPayments(boss)).rows;
    expect(pays).toHaveLength(1);
    expect(pays[0]).toMatchObject({ number: "PAY-00001", method: "cheque", cheque_number: "000123", sent_on: null }); // the thrown-away draft used no number
    expect((await getInvoice(boss, bill.id)).residual).toBe("0.00");
  });

  it("marks money going out as sent, and takes the mark off", async () => {
    const p = (await listPayments(boss)).rows[0]!;
    await expect(markPaymentSent(reader, p.id, true)).rejects.toBeInstanceOf(ForbiddenError);
    await markPaymentSent(boss, p.id, true, `${Y}-02-11`);
    expect((await getPayment(boss, p.id)).sent_on).toBe(`${Y}-02-11`);
    expect((await listPayments(boss, { sent: ["yes"] })).rows.map((r) => r.id)).toEqual([p.id]);
    await markPaymentSent(boss, p.id, false);
    expect((await listPayments(boss, { sent: ["no"] })).rows.map((r) => r.id)).toEqual([p.id]);
  });
});

describe("cash rounding", () => {
  it("rounds customer totals to the step, books the difference, and leaves bills exact", async () => {
    const buyer = (await createParty(boss, { name: "Cash Buyer", isCustomer: true })).id;
    await expect(setCashRounding(reader, "1")).rejects.toBeInstanceOf(ForbiddenError);
    await setCashRounding(boss, "1");
    const doc = (kind: "out_invoice" | "in_bill", party: string) =>
      saveInvoice(boss, { kind, outletId: hq, partyId: party, invoiceDate: `${Y}-03-01`, lines: [{ description: "Tea", qty: "3", unitPrice: "33.10", taxRate: "15" }] }); // 99.30 + 14.90 = 114.20
    const inv = await doc("out_invoice", buyer);
    expect([inv.total, inv.rounding]).toEqual(["114.00", "-0.20"]);
    expect((await doc("in_bill", supp)).rounding).toBe("0.00");
    const posted = await postInvoice(boss, inv.id);
    const move = await getMove(boss, posted.move_id!);
    const diff = (await listAccounts(boss)).find((a) => a.code === "5960")!.id;
    expect(move.lines.find((l) => l.account_id === diff)).toMatchObject({ debit: "0.20", credit: "0.00" }); // rounded down: a small cost
    const cn = await draftCreditNote(boss, inv.id, { date: `${Y}-03-02` });
    expect([cn.total, cn.rounding]).toEqual(["114.00", "-0.20"]); // the credit note mirrors it
    await setCashRounding(boss, "");
    expect((await doc("out_invoice", buyer)).total).toBe("114.20");
    // Turning rounding off later doesn't change what a full credit note of a rounded invoice gives back...
    expect((await draftCreditNote(boss, inv.id, { date: `${Y}-03-02` })).total).toBe("114.00");
    // ...and turning it on doesn't round the credit note of an invoice that was exact.
    const exact = await postInvoice(boss, (await doc("out_invoice", buyer)).id);
    await setCashRounding(boss, "5");
    expect((await draftCreditNote(boss, exact.id, { date: `${Y}-03-02` })).total).toBe("114.20");
    // A small total that would round to nothing stays as it is.
    const tiny = await saveInvoice(boss, { kind: "out_invoice", outletId: hq, partyId: buyer, invoiceDate: `${Y}-03-01`, lines: [{ description: "Sweet", qty: "1", unitPrice: "2", taxRate: "0" }] });
    expect([tiny.total, tiny.rounding]).toEqual(["2.00", "0.00"]);
    await setCashRounding(boss, "");
  });
});

describe("cheques, delivery and incoterms", () => {
  it("prints a posted cheque payment with the amount in words, and nothing else", async () => {
    const p = (await listPayments(boss)).rows.find((r) => r.method === "cheque")!;
    const c = await chequePrint(boss, p.id);
    expect([c.amount_in_words, c.currency, c.payment.cheque_number]).toEqual(["One Hundred Taka Only", "BDT", "000123"]);
    const d = await saveDraftPayment(boss, payInput("7.00", { method: "transfer", autoApply: false }));
    await postDraftPayments(boss, [d.id]);
    const transfer = (await listPayments(boss)).rows.find((r) => r.method === "transfer")!;
    await expect(chequePrint(boss, transfer.id)).rejects.toThrow(/by cheque/);
  });

  it("keeps a delivery address and incoterm, and carries them to the credit note", async () => {
    const buyer = (await createParty(boss, { name: "Export Buyer", isCustomer: true })).id;
    await expect(saveInvoice(boss, { kind: "out_invoice", outletId: hq, partyId: buyer, invoiceDate: `${Y}-05-01`, incoterm: "XYZ" as never, lines: [{ description: "Fish", qty: "1", unitPrice: "100", taxRate: "0" }] })).rejects.toThrow();
    const inv = await saveInvoice(boss, { kind: "out_invoice", outletId: hq, partyId: buyer, invoiceDate: `${Y}-05-01`, deliveryAddress: "Warehouse 4, Chattogram", incoterm: "FOB", incotermPlace: "Chattogram port", lines: [{ description: "Fish", qty: "1", unitPrice: "100", taxRate: "0" }] });
    expect([inv.delivery_address, inv.incoterm, inv.incoterm_place]).toEqual(["Warehouse 4, Chattogram", "FOB", "Chattogram port"]);
    await postInvoice(boss, inv.id);
    const cn = await draftCreditNote(boss, inv.id, { date: `${Y}-05-02` });
    expect([cn.incoterm, cn.delivery_address]).toEqual(["FOB", "Warehouse 4, Chattogram"]);
  });
});
