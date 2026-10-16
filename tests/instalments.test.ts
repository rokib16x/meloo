import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listAccounts, listJournals, trialBalance } from "../modules/accounting/service";
import { agedBalances, dueSchedule, earlyDiscountOffer, getInvoice, listTerms, overdueCustomers, postInvoice, registerPayment, saveInvoice, saveTerm, takeEarlyDiscount } from "../modules/billing/service";
import { createParty } from "../modules/contacts/service";
import { UserError } from "../src/platform/errors";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { rootOutletId } from "../src/platform/org/outlets";
import type { Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let t: string, boss: Ctx, hq: string, bank: string, cust: string;
const day = (n: number) => new Date(Date.now() + n * 86400_000).toISOString().slice(0, 10);
const TODAY = day(0);
const invoice = (extra: Record<string, unknown> = {}, price = "1000") =>
  saveInvoice(boss, { kind: "out_invoice", outletId: hq, partyId: cust, invoiceDate: TODAY, lines: [{ description: "Service", qty: "1", unitPrice: price, taxRate: "15" }], ...extra });
const termId = async (name: string) => (await listTerms(boss)).find((x) => x.name === name)!.id;

beforeAll(async () => {
  await freshDb();
  t = await newTenant("inst");
  await installModules(t, catalogue, ["billing"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  await setUserRoles(boss, boss.userId, ["Owner", "Chief Accountant", "Contacts Manager", "Products Manager", "Billing Manager"].map((n) => roles.find((r) => r.name === n)!.id));
  hq = await withTenant(t, rootOutletId);
  bank = (await listJournals(boss)).find((j) => j.code === "BNK")!.id;
  cust = (await createParty(boss, { name: "Star Kebab", isCustomer: true })).id;
});
afterAll(closePools);

describe("payment terms with instalments", () => {
  it("must add up to 100% and say how many days", async () => {
    await expect(saveTerm(boss, { name: "Bad", lines: [{ pct: 30, days: 0 }, { pct: 60, days: 30 }] })).rejects.toThrow("100%");
    await expect(saveTerm(boss, { name: "Empty" })).rejects.toBeInstanceOf(UserError);
    await expect(saveTerm(boss, { name: "Disc", days: 30, discountPct: 2 })).rejects.toThrow("how many days");
    await saveTerm(boss, { name: "30/70", lines: [{ pct: 30, days: 0 }, { pct: 70, days: 30 }] });
    await saveTerm(boss, { name: "2/10 net 30", days: 30, discountPct: 2, discountDays: 10 });
    const terms = await listTerms(boss);
    expect(terms.find((x) => x.name === "30/70")).toMatchObject({ days: 30, lines: [{ pct: "30.0000", days: 0 }, { pct: "70.0000", days: 30 }] });
    expect(terms.find((x) => x.name === "2/10 net 30")).toMatchObject({ discount_pct: "2.0000", discount_days: 10, lines: [] });
  });

  it("split an invoice into dated amounts when it is posted, the last taking the remainder", async () => {
    const d = await invoice({ termId: await termId("30/70") }, "333.33");
    expect(d.due_date).toBe(day(30));
    expect(await dueSchedule(boss, d.id)).toEqual([expect.objectContaining({ seq: 1, due_date: day(30), amount: "383.33" })]); // not yet posted: one due date for the whole total
    const p = await postInvoice(boss, d.id);
    const rows = await dueSchedule(boss, p.id);
    expect(rows.map((r) => [r.due_date, r.amount, r.residual])).toEqual([[TODAY, "115.00", "115.00"], [day(30), "268.33", "268.33"]]);
    expect(Number(rows[0]!.amount) + Number(rows[1]!.amount)).toBe(383.33);
  });

  it("ageing and follow-ups see the first instalment as overdue while the last is still to come", async () => {
    const d = await invoice({ invoiceDate: day(-40), termId: await termId("30/70") }, "1000");
    await postInvoice(boss, d.id);
    // 30% = 345.00 was due 40 days ago, 70% = 805.00 was due 10 days ago: both overdue.
    const aged = await agedBalances(boss, "receivable", TODAY);
    const row = aged.rows.find((r) => r.party_id === cust)!;
    expect(row.d31_60).toBe("345.00");
    expect(row.d1_30).toBe("805.00");
    const fresh = await invoice({ invoiceDate: day(-5), termId: await termId("30/70") }, "1000");
    await postInvoice(boss, fresh.id);
    const aged2 = (await agedBalances(boss, "receivable", TODAY)).rows.find((r) => r.party_id === cust)!;
    expect(aged2.d1_30).toBe("1150.00"); // 805.00 + the first 30% (345.00) of the newer invoice, due 5 days ago
    expect(aged2.current).toBe("1188.33"); // the newer invoice's 70% (805.00) plus both parts of the earlier 383.33 invoice
    const over = (await overdueCustomers(boss)).find((r) => r.party_id === cust)!;
    expect(over.invoices).toBe(2);
    expect(Number(over.overdue)).toBe(345 + 805 + 345);
  });

  it("a payment settles the earliest instalment first", async () => {
    const d = await invoice({ termId: await termId("30/70") }, "1000");
    const p = await postInvoice(boss, d.id);
    await registerPayment(boss, { kind: "in", partyId: cust, amount: "200", date: TODAY, journalId: bank, outletId: hq, allocations: [{ invoiceId: p.id, amount: "200" }] });
    const rows = await dueSchedule(boss, p.id);
    expect(rows.map((r) => r.residual)).toEqual(["145.00", "805.00"]);
  });
});

describe("early-payment discount", () => {
  it("is carried on the invoice and offered until its last day", async () => {
    const d = await invoice({ termId: await termId("2/10 net 30") }, "1000");
    expect(d).toMatchObject({ discount_pct: "2.0000", discount_until: day(10), due_date: day(30) });
    const p = await postInvoice(boss, d.id);
    expect(await earlyDiscountOffer(boss, p.id)).toMatchObject({ available: true, amount: "23.00", until: day(10) });
  });

  it("is given as a credit note that lowers what is owed and the books, once", async () => {
    const recv = (await listAccounts(boss)).find((a) => a.code === "1200" || /receivable/i.test(a.name))!;
    const before = (await trialBalance(boss)).rows.find((r) => r.code === recv.code)?.balance ?? "0.00";
    const d = await invoice({ termId: await termId("2/10 net 30") }, "1000");
    const p = await postInvoice(boss, d.id);
    const res = await takeEarlyDiscount(boss, p.id);
    expect(res.amount).toBe("23.00");
    const after = await getInvoice(boss, p.id);
    expect(after.residual).toBe("1127.00");
    expect(after.allocations.map((a) => a.amount)).toEqual(["23.00"]);
    const now = (await trialBalance(boss)).rows.find((r) => r.code === recv.code)?.balance ?? "0.00";
    expect(Number(now) - Number(before)).toBeCloseTo(1150 - 23, 2);
    expect(await earlyDiscountOffer(boss, p.id)).toMatchObject({ available: false, taken: true });
    await expect(takeEarlyDiscount(boss, p.id)).rejects.toThrow("already taken");
  });

  it("is refused after the offer ends, after a payment, and on invoices without it", async () => {
    const late = await postInvoice(boss, (await invoice({ invoiceDate: day(-20), termId: await termId("2/10 net 30") })).id);
    await expect(takeEarlyDiscount(boss, late.id)).rejects.toThrow("offer ended");
    const paid = await postInvoice(boss, (await invoice({ termId: await termId("2/10 net 30") })).id);
    await registerPayment(boss, { kind: "in", partyId: cust, amount: "100", date: TODAY, journalId: bank, outletId: hq, allocations: [{ invoiceId: paid.id, amount: "100" }] });
    await expect(takeEarlyDiscount(boss, paid.id)).rejects.toThrow("before any payment");
    const plain = await postInvoice(boss, (await invoice({ termsDays: 30 })).id);
    expect(await earlyDiscountOffer(boss, plain.id)).toMatchObject({ available: false, reason: null });
    await expect(takeEarlyDiscount(boss, plain.id)).rejects.toBeInstanceOf(UserError);
  });
});
