import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createParty } from "../modules/contacts/service";
import { addCurrency, listCurrencies, rateOnTx, setRate } from "../modules/accounting/currency";
import { listAccounts, listJournals, partyBalances, trialBalance, type Account } from "../modules/accounting/service";
import { agedBalances, getInvoice, postInvoice, registerPayment, saveInvoice, unallocate, vatReport } from "../modules/billing/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { rootOutletId } from "../src/platform/org/outlets";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let t: string, hq: string, bank: string, cust: string, supp: string;
let boss: Ctx, reader: Ctx;
let acc: Record<string, Account>;

const invoice = async (kind: "out_invoice" | "in_bill", party: string, date: string, amount: string, currency?: string, fxRate?: string) =>
  postInvoice(boss, (await saveInvoice(boss, { kind, outletId: hq, partyId: party, invoiceDate: date, currency, fxRate, lines: [{ description: "Goods", qty: "1", unitPrice: amount, taxRate: "0" }] })).id);
const pay = (kind: "in" | "out", party: string, date: string, amount: string, currency?: string, fxRate?: string, invoiceId?: string) =>
  registerPayment(boss, { kind, partyId: party, amount, date, journalId: bank, outletId: hq, currency, fxRate, allocations: invoiceId ? [{ invoiceId, amount }] : [], autoApply: !invoiceId });
const balanceOf = async (code: string) => Number((await trialBalance(boss)).rows.find((r) => r.code === code)?.balance ?? 0);

beforeAll(async () => {
  await freshDb();
  t = await newTenant("fx");
  await installModules(t, catalogue, ["accounting", "billing"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  await setUserRoles(boss, boss.userId, ["Owner", "Chief Accountant", "Billing Manager", "Contacts Manager"].map((n) => roles.find((r) => r.name === n)!.id));
  reader = await newUser(t, "rae");
  await setUserRoles(boss, reader.userId, [roles.find((r) => r.name === "Accounting Reader")!.id]);
  hq = await withTenant(t, rootOutletId);
  acc = Object.fromEntries((await listAccounts(boss)).map((a) => [a.code, a]));
  bank = (await listJournals(boss)).find((j) => j.code === "BNK")!.id;
  cust = (await createParty(boss, { name: "Acme Inc", isCustomer: true })).id;
  supp = (await createParty(boss, { name: "Globex", isSupplier: true })).id;
  await addCurrency(boss, { code: "usd", name: "US dollar", symbol: "$" });
  await setRate(boss, { code: "USD", date: "2026-01-01", rate: "100" });
  await setRate(boss, { code: "USD", date: "2026-02-01", rate: "110" });
  await setRate(boss, { code: "USD", date: "2026-03-01", rate: "105" });
});
afterAll(closePools);

describe("currencies and rates", () => {
  it("uses the rate of the day or the latest before it, and asks for one when there is none", async () => {
    expect(await withTenant(t, (tx) => rateOnTx(tx, "USD", "2026-01-20"))).toBe("100.00000000");
    expect(await withTenant(t, (tx) => rateOnTx(tx, "USD", "2026-02-01"))).toBe("110.00000000");
    expect(await withTenant(t, (tx) => rateOnTx(tx, "BDT", "2026-02-01"))).toBe("1");
    await expect(withTenant(t, (tx) => rateOnTx(tx, "USD", "2025-12-31"))).rejects.toThrow(/no exchange rate/);
    expect((await listCurrencies(boss)).map((c) => [c.code, c.is_base])).toEqual([["BDT", true], ["USD", false]]);
    await expect(setRate(reader, { code: "USD", date: "2026-04-01", rate: "1" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(setRate(boss, { code: "BDT", date: "2026-04-01", rate: "1" })).rejects.toThrow(/always 1/);
  });
});

describe("customer invoice in dollars", () => {
  it("books at the invoice rate and shows the gain when the dollars arrive at a better rate", async () => {
    const inv = await invoice("out_invoice", cust, "2026-01-10", "1000", "USD");
    expect(inv.currency).toBe("USD");
    expect(inv.total).toBe("1000.00"); // the document stays in dollars
    expect(await balanceOf("1100")).toBe(100000); // the ledger is in taka
    const p = await pay("in", cust, "2026-02-05", "1000", "USD");
    expect(Number(p.fx_rate)).toBe(110);
    expect(await balanceOf("1010")).toBe(110000);
    expect(await balanceOf("1100")).toBe(0); // the customer owes nothing, in dollars or in taka
    expect(await balanceOf("4950")).toBe(-10000); // credit balance = gain
    expect((await getInvoice(boss, inv.id)).residual).toBe("0.00");
    const tb = await trialBalance(boss);
    expect(tb.total_debit).toBe(tb.total_credit);
  });

  it("books a loss when the rate falls, in parts, and undoing the payment undoes the difference", async () => {
    const inv = await invoice("out_invoice", cust, "2026-02-06", "500", "USD"); // rate 110
    const before = await balanceOf("5970");
    const p1 = await pay("in", cust, "2026-03-02", "200", "USD", undefined, inv.id); // rate 105
    await pay("in", cust, "2026-03-02", "300", "USD", undefined, inv.id);
    expect(await balanceOf("5970")).toBe(before + 2500); // 500 x (110 - 105)
    expect((await partyBalances(boss, "receivable", "2026-12-31")).length).toBe(0);
    const full = await getInvoice(boss, inv.id);
    const a = full.allocations.find((x) => x.payment_id === p1.id)!;
    await unallocate(boss, a.id);
    expect(await balanceOf("5970")).toBe(before + 1500); // only the 300 part is still settled: 300 x 5
    const tb = await trialBalance(boss);
    expect(tb.total_debit).toBe(tb.total_credit);
  });

  it("refuses to settle a dollar invoice with taka, and reports aged amounts in taka", async () => {
    const inv = await invoice("out_invoice", cust, "2026-03-03", "100", "USD", "120"); // typed rate wins
    expect(inv.fx_rate).toBe("120.00000000");
    await expect(pay("in", cust, "2026-03-04", "12000", undefined, undefined, inv.id)).rejects.toThrow(/can't be settled/);
    const aged = await agedBalances(boss, "receivable", "2026-03-10");
    expect(aged.total).toBe("13000.00"); // 12,000 for this invoice, plus 1,000 left on the earlier one after its unapplied 200 dollars
  });
});

describe("supplier bill in dollars", () => {
  it("books a loss when paying more taka than the bill was booked at", async () => {
    const bill = await invoice("in_bill", supp, "2026-01-15", "200", "USD"); // 20,000
    expect(await balanceOf("2000")).toBe(-20000);
    await pay("out", supp, "2026-02-10", "200", "USD", undefined, bill.id); // 22,000
    expect(await balanceOf("2000")).toBe(0);
    expect(await balanceOf("5970")).toBeGreaterThanOrEqual(2000);
    const tb = await trialBalance(boss);
    expect(tb.total_debit).toBe(tb.total_credit);
  });
});

describe("vat in dollars", () => {
  it("is reported in taka", async () => {
    const draft = await saveInvoice(boss, { kind: "out_invoice", outletId: hq, partyId: cust, invoiceDate: "2026-03-05", currency: "USD", lines: [{ description: "Service", qty: "1", unitPrice: "100", taxRate: "15" }] });
    await postInvoice(boss, draft.id);
    const v = await vatReport(boss, { from: "2026-03-05", to: "2026-03-05" });
    expect(v.output_vat).toBe("1575.00"); // 15 dollars at 105
  });
});

describe("period-end revaluation", () => {
  it("shows the unrealised gain or loss on open foreign balances and reverses it the next day", async () => {
    const { revalueForeignBalances, listRevaluations } = await import("../modules/billing/revaluation");
    // State by now: Alpha-style open USD items from the tests above exist; compare before and after on a clean customer.
    const c2 = (await createParty(boss, { name: "Reval Co", isCustomer: true })).id;
    const s2 = (await createParty(boss, { name: "Reval Supplier", isSupplier: true })).id;
    await setRate(boss, { code: "USD", date: "2026-03-20", rate: "130" });
    const open = await invoice("out_invoice", c2, "2026-03-10", "100", "USD"); // booked at 105 = 10,500
    const bill = await invoice("in_bill", s2, "2026-03-10", "50", "USD"); // 5,250
    expect(open.fx_rate).toBe("105.00000000");
    const before = await trialBalance(boss, { to: "2026-03-25" });
    const r = await revalueForeignBalances(boss, { asOf: "2026-03-25" });
    // everything open in USD is worth more at 130, customers' dollars as a gain and suppliers' as a loss; the net is what we check against the ledger
    const afterDay = await trialBalance(boss, { to: "2026-03-25" });
    const gainAfter = Number(afterDay.rows.find((x) => x.code === "4950")?.balance ?? 0) - Number(before.rows.find((x) => x.code === "4950")?.balance ?? 0);
    const lossAfter = Number(afterDay.rows.find((x) => x.code === "5970")?.balance ?? 0) - Number(before.rows.find((x) => x.code === "5970")?.balance ?? 0);
    expect(-gainAfter + -lossAfter).toBe(Number(r.net)); // gains are credits (negative balance), losses debits
    expect(afterDay.total_debit).toBe(afterDay.total_credit);
    const reversed = await trialBalance(boss, { to: "2026-03-26" });
    expect(Number(reversed.rows.find((x) => x.code === "4950")?.balance ?? 0)).toBe(Number(before.rows.find((x) => x.code === "4950")?.balance ?? 0));
    expect(Number(reversed.rows.find((x) => x.code === "5970")?.balance ?? 0)).toBe(Number(before.rows.find((x) => x.code === "5970")?.balance ?? 0));
    // the customer now owes what 100 dollars are worth at 130, and the supplier is owed what 50 dollars are worth
    expect((await partyBalances(boss, "receivable", "2026-03-25")).find((x) => x.party_name === "Reval Co")?.balance).toBe("13000.00");
    expect((await partyBalances(boss, "payable", "2026-03-25")).find((x) => x.party_name === "Reval Supplier")?.balance).toBe("6500.00");
    expect((await partyBalances(boss, "receivable", "2026-03-26")).find((x) => x.party_name === "Reval Co")?.balance).toBe("10500.00");
    await expect(revalueForeignBalances(boss, { asOf: "2026-03-25" })).rejects.toThrow(/already revalued/);
    expect((await listRevaluations(boss))[0]).toMatchObject({ as_of: "2026-03-25" });
    void bill;
  });
});

describe("revaluing credit left on a foreign credit note", () => {
  it("moves the customer's credit to the closing rate, as a loss when the currency rises", async () => {
    const { revalueForeignBalances } = await import("../modules/billing/revaluation");
    const { draftCreditNote } = await import("../modules/billing/service");
    const c3 = (await createParty(boss, { name: "Credit Abroad", isCustomer: true })).id;
    await setRate(boss, { code: "USD", date: "2026-04-01", rate: "100" });
    const inv = await invoice("out_invoice", c3, "2026-04-02", "100", "USD"); // 10,000 at 100
    await pay("in", c3, "2026-04-02", inv.total, "USD", "100", inv.id);
    const cn = await draftCreditNote(boss, inv.id, { date: "2026-04-03" });
    await postInvoice(boss, cn.id); // the whole 100 dollars (plus tax) is now credit for the customer
    expect((await getInvoice(boss, cn.id)).residual).toBe(inv.total);
    await setRate(boss, { code: "USD", date: "2026-04-20", rate: "120" });
    await revalueForeignBalances(boss, { asOf: "2026-04-25" });
    // We owe the customer more in taka now: their balance goes further into credit by the rise on what is left.
    const before = Number(inv.total) * 100;
    const after = Number(inv.total) * 120;
    expect(Number((await partyBalances(boss, "receivable", "2026-04-25")).find((x) => x.party_name === "Credit Abroad")?.balance)).toBe(-after);
    expect(Number((await partyBalances(boss, "receivable", "2026-04-26")).find((x) => x.party_name === "Credit Abroad")?.balance)).toBe(-before);
  });
});
