import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDimensionValue, listAccounts, listDimensions, listJournals, postMove, saveDraftMove, trialBalance } from "../modules/accounting/service";
import { confirmLoan, deleteDraftLoan, getLoan, listLoans, loanTotals, payLoanInstalments, saveLoan } from "../modules/accounting/loans";
import { analyticItems, createAccountTag, fiscalYearOf, getChequeLayout, getFiscalYearEnd, listAccountTags, setAccountTags, setChequeLayout, setFiscalYearEnd, setMoveReviewed } from "../modules/accounting/setup";
import { journalItems } from "../modules/accounting/review";
import { chequePrint, draftPaymentsFor, vatByRate, postInvoice, registerPayment, saveDraftPayment, saveInvoice } from "../modules/billing/service";
import { createParty } from "../modules/contacts/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { rootOutletId } from "../src/platform/org/outlets";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let boss: Ctx, clerk: Ctx;
let hq: string, bank: string, gen: string, bankName: string;
let a: Record<string, string>;
const Y = String(new Date().getUTCFullYear() - 1);

beforeAll(async () => {
  await freshDb();
  const t = await newTenant("loans");
  await installModules(t, catalogue, ["billing"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Chief Accountant", "Contacts Manager", "Billing Manager"].map(id));
  clerk = await newUser(t, "cleo");
  await setUserRoles(boss, clerk.userId, [id("Accountant"), id("Billing Manager"), id("Contacts Manager")]);
  hq = await withTenant(t, rootOutletId);
  const journals = await listJournals(boss);
  bank = journals.find((j) => j.code === "BNK")!.id;
  bankName = journals.find((j) => j.code === "BNK")!.name;
  gen = journals.find((j) => j.code === "GEN")!.id;
  a = Object.fromEntries((await listAccounts(boss)).map((x) => [x.code, x.id]));
});
afterAll(closePools);

const loanInput = (extra: Record<string, unknown> = {}) => ({
  name: "Term loan", amount: "120000", rate: "12", months: 12, receivedOn: `${Y}-01-01`, firstDue: `${Y}-02-01`,
  journalId: bank, loanAccountId: a["2400"]!, interestAccountId: a["5700"]!, outletId: hq, ...extra,
});

describe("loans", () => {
  it("works out equal instalments whose principal adds up to the loan, and only managers set loans up", async () => {
    await expect(saveLoan(clerk, loanInput())).rejects.toBeInstanceOf(ForbiddenError);
    await expect(saveLoan(boss, loanInput({ loanAccountId: a["5700"] }))).rejects.toThrow(/liability account/);
    await expect(saveLoan(boss, loanInput({ firstDue: `${Y}-01-01` }))).rejects.toThrow(/after the money is received/);
    const { id } = await saveLoan(boss, loanInput());
    const draft = await getLoan(boss, id);
    expect(draft.lines).toHaveLength(12);
    expect(draft.lines[0]).toMatchObject({ due_date: `${Y}-02-01`, interest: "1200.00", payment: "10661.85" });
    expect(draft.lines.at(-1)).toMatchObject({ due_date: `${Number(Y) + 1}-01-01`, outstanding: "0.00" });
    const principal = draft.lines.reduce((n, l) => n + Math.round(Number(l.principal) * 100), 0);
    expect(principal).toBe(12_000_000); // checked in cents: the schedule clears the loan exactly
    // An interest-free loan is the amount split evenly.
    const free = await saveLoan(boss, loanInput({ name: "Owner loan", rate: "0", months: 3, amount: "1000" }));
    expect((await getLoan(boss, free.id)).lines.map((l) => [l.principal, l.interest])).toEqual([["333.33", "0.00"], ["333.33", "0.00"], ["333.34", "0.00"]]);
    await deleteDraftLoan(boss, free.id);
  });

  it("books the money received, then each instalment, and closes when paid off", async () => {
    const [loan] = await listLoans(boss);
    await confirmLoan(boss, loan!.id, { bookReceipt: true });
    await expect(confirmLoan(boss, loan!.id)).rejects.toThrow(/already confirmed/);
    await expect(deleteDraftLoan(boss, loan!.id)).rejects.toThrow(/can't be deleted/);
    expect((await trialBalance(boss)).rows.find((r) => r.code === "2400")?.balance).toBe("-120000.00");
    await expect(payLoanInstalments(clerk, loan!.id)).rejects.toBeInstanceOf(ForbiddenError);
    expect(await payLoanInstalments(boss, loan!.id)).toEqual({ paid: 1 });
    expect(await payLoanInstalments(boss, loan!.id, { upTo: `${Y}-05-15` })).toEqual({ paid: 3 });
    const after = await getLoan(boss, loan!.id);
    expect(after.instalments_paid).toBe(4);
    expect(after.next_due).toBe(`${Y}-06-01`);
    const tb = (await trialBalance(boss)).rows;
    expect(tb.find((r) => r.code === "2400")?.balance).toBe(`-${after.outstanding}`);
    expect(tb.find((r) => r.code === "5700")?.balance).toBe(after.interest_paid);
    expect(await payLoanInstalments(boss, loan!.id, { upTo: `${Number(Y) + 5}-01-01` })).toEqual({ paid: 8 });
    const done = await getLoan(boss, loan!.id);
    expect([done.state, done.outstanding]).toEqual(["closed", "0.00"]);
    expect((await trialBalance(boss)).rows.find((r) => r.code === "2400")?.balance).toBe("0.00");
    await expect(payLoanInstalments(boss, loan!.id)).rejects.toThrow(/paid off/);
    expect(await loanTotals(boss)).toMatchObject({ amount: "120000.00", outstanding: "0.00", interest_paid: done.interest_paid });
  });
});

describe("account tags, fiscal year, reviews, analytic items", () => {
  it("tags accounts and filters the trial balance by them", async () => {
    await expect(createAccountTag(clerk, "Operating")).rejects.toBeInstanceOf(ForbiddenError);
    const op = await createAccountTag(boss, "Operating");
    await expect(createAccountTag(boss, "Operating")).rejects.toThrow(/already a tag/);
    await setAccountTags(boss, a["5700"]!, [op.id]);
    expect((await listAccountTags(boss))[0]!.accounts).toEqual([a["5700"]]);
    expect((await trialBalance(boss, { tagId: op.id })).rows.map((r) => r.code)).toEqual(["5700"]);
  });

  it("keeps the fiscal year end, and works out the year a date falls in", async () => {
    expect(await getFiscalYearEnd(boss)).toEqual({ month: 12, day: 31 });
    await expect(setFiscalYearEnd(boss, { month: 2, day: 29 })).rejects.toThrow(/28 days/);
    await expect(setFiscalYearEnd(clerk, { month: 6, day: 30 })).rejects.toBeInstanceOf(ForbiddenError);
    await setFiscalYearEnd(boss, { month: 6, day: 30 });
    expect(await getFiscalYearEnd(boss)).toEqual({ month: 6, day: 30 });
    expect(fiscalYearOf({ month: 6, day: 30 }, "2026-12-14")).toEqual({ from: "2026-07-01", to: "2027-06-30" });
    expect(fiscalYearOf({ month: 6, day: 30 }, "2026-03-01")).toEqual({ from: "2025-07-01", to: "2026-06-30" });
    expect(fiscalYearOf({ month: 12, day: 31 }, "2026-12-31")).toEqual({ from: "2026-01-01", to: "2026-12-31" });
  });

  it("marks entries reviewed, and lists what is left to review", async () => {
    const d = await saveDraftMove(boss, { journalId: gen, outletId: hq, date: `${Y}-08-01`, narration: "Fee", lines: [{ accountId: a["5900"]!, debit: "50.00" }, { accountId: a["1000"]!, credit: "50.00" }] });
    const m = await postMove(boss, d.id);
    const before = (await journalItems(boss, { toReview: true })).total;
    await setMoveReviewed(clerk, m.id, true);
    expect((await journalItems(boss, { toReview: true })).total).toBe(before - 2);
    await setMoveReviewed(boss, m.id, false);
    expect((await journalItems(boss, { toReview: true })).total).toBe(before);
  });

  it("lists tagged lines with each tag's share, adding up in the database", async () => {
    const bl = (await listDimensions(boss)).find((x) => x.key === "business_line")!.id;
    const trd = (await addDimensionValue(boss, { dimensionKey: "business_line", code: "TRD", name: "Trading" })).id;
    const cld = (await addDimensionValue(boss, { dimensionKey: "business_line", code: "CLD", name: "Cold storage" })).id;
    const d = await saveDraftMove(boss, { journalId: gen, outletId: hq, date: `${Y}-08-02`, narration: "Sale", lines: [{ accountId: a["1000"]!, debit: "100.00" }, { accountId: a["4000"]!, credit: "100.00", split: { [bl]: [{ valueId: trd, share: "66.67" }, { valueId: cld, share: "33.33" }] } }] });
    await postMove(boss, d.id);
    const r = await analyticItems(boss, { dimensionId: bl });
    expect(r.rows.map((x) => [x.tag, x.amount]).sort()).toEqual([["Cold storage", "33.33"], ["Trading", "66.67"]]);
    expect(r.amount).toBe("100.00");
    expect((await analyticItems(boss, { valueId: cld })).total).toBe(1);
  });
});

describe("cheque layouts and draft payments waiting", () => {
  it("prints a bank's cheque at its own positions", async () => {
    await expect(setChequeLayout(boss, gen, null)).rejects.toThrow(/bank journals/);
    await expect(setChequeLayout(clerk, bank, null)).rejects.toBeInstanceOf(ForbiddenError);
    await setChequeLayout(boss, bank, { dateTop: 6, dateLeft: 160, payeeTop: 20, payeeLeft: 25, wordsTop: 30, wordsLeft: 25, figuresTop: 38, figuresLeft: 160, crossing: false });
    expect((await getChequeLayout(boss, bank)).dateLeft).toBe(160);
    const supp = (await createParty(boss, { name: "Paper Mill", isSupplier: true })).id;
    const pay = await registerPayment(boss, { kind: "out", partyId: supp, amount: "500", date: `${Y}-08-05`, journalId: bank, outletId: hq, method: "cheque", chequeNumber: "77" });
    expect((await chequePrint(boss, pay.id)).layout).toMatchObject({ dateLeft: 160, crossing: false });
    await setChequeLayout(boss, bank, null);
    expect((await chequePrint(boss, pay.id)).layout).toBeNull();
    expect(bankName).toBeTruthy();
  });

  it("an invoice shows the draft payments that will pay it", async () => {
    const cust = (await createParty(boss, { name: "Rahim Traders", isCustomer: true })).id;
    const inv = await postInvoice(boss, (await saveInvoice(boss, { kind: "out_invoice", outletId: hq, partyId: cust, invoiceDate: `${Y}-08-01`, lines: [{ description: "Goods", qty: "1", unitPrice: "300", taxRate: "0" }] })).id);
    expect(await draftPaymentsFor(boss, inv.id)).toEqual([]);
    const mixed = await saveInvoice(boss, { kind: "out_invoice", outletId: hq, partyId: cust, invoiceDate: `${Y}-08-01`, lines: [{ description: "A", qty: "1", unitPrice: "100", taxRate: "15" }, { description: "B", qty: "2", unitPrice: "100", taxRate: "5" }, { description: "C", qty: "1", unitPrice: "50", taxRate: "15" }] });
    expect(await vatByRate(boss, mixed.id)).toEqual([{ rate: "15", base: "150.00", tax: "22.50" }, { rate: "5", base: "200.00", tax: "10.00" }]);
    await saveDraftPayment(boss, { kind: "in", partyId: cust, amount: "300", date: `${Y}-08-09`, journalId: bank, outletId: hq, allocations: [{ invoiceId: inv.id, amount: "300" }] });
    await saveDraftPayment(boss, { kind: "in", partyId: cust, amount: "50", date: `${Y}-08-10`, journalId: bank, outletId: hq, autoApply: true });
    expect((await draftPaymentsFor(boss, inv.id)).map((x) => [x.amount, x.named])).toEqual([["300.00", true], ["50.00", false]]);
  });
});
