import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createParty } from "../modules/contacts/service";
import { budgetVsActual, cashFlow, createRecurring, listRecurring, partnerLedger, runRecurring, setBudget } from "../modules/accounting/extras";
import { listAccounts, listJournals, listMoves, postMove, saveDraftMove, type Account } from "../modules/accounting/service";
import { listTaxes, listTerms, saveTax, saveTaxGroup, saveTerm, taxBreakdown } from "../modules/billing/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { rootOutletId } from "../src/platform/org/outlets";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let t: string, hq: string, gen: string, bnk: string, cust: string;
let boss: Ctx, reader: Ctx;
let acc: Record<string, Account>;
const post = async (date: string, lines: { a: string; d: string; c: string; party?: string }[]) => {
  const m = await saveDraftMove(boss, { journalId: gen, outletId: hq, date, lines: lines.map((l) => ({ accountId: acc[l.a]!.id, debit: l.d, credit: l.c, partyId: l.party })) });
  return postMove(boss, m.id);
};

beforeAll(async () => {
  await freshDb();
  t = await newTenant("extras");
  await installModules(t, catalogue, ["accounting", "billing"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  await setUserRoles(boss, boss.userId, ["Owner", "Chief Accountant", "Contacts Manager", "Billing Manager"].map((n) => roles.find((r) => r.name === n)!.id));
  reader = await newUser(t, "rae");
  await setUserRoles(boss, reader.userId, [roles.find((r) => r.name === "Accounting Reader")!.id]);
  hq = await withTenant(t, rootOutletId);
  acc = Object.fromEntries((await listAccounts(boss)).map((a) => [a.code, a]));
  const js = await listJournals(boss);
  gen = js.find((j) => j.code === "GEN")!.id;
  bnk = js.find((j) => j.code === "BNK")!.id;
  cust = (await createParty(boss, { name: "Star Kebab", isCustomer: true })).id;
});
afterAll(closePools);

describe("taxes and payment terms", () => {
  it("come with the usual ones, accept new ones and refuse duplicates", async () => {
    expect((await listTaxes(boss)).map((x) => x.name)).toContain("VAT 15%");
    expect((await listTerms(boss)).map((x) => x.days)).toContain(30);
    await saveTax(boss, { name: "Super duty 25%", rate: "25", scope: "sales" });
    await expect(saveTax(boss, { name: "Super duty 25%", rate: "25", scope: "sales" })).rejects.toThrow(/already exists/);
    expect((await listTaxes(boss, { forKind: "purchase" })).map((x) => x.name)).not.toContain("Super duty 25%");
    await saveTerm(boss, { name: "Net 45", days: 45 });
    // A group: 15% + 5% added is 20%; compounded is 20.75%.
    const all = await listTaxes(boss);
    const vat = all.find((x) => x.name === "VAT 15%")!.id, five = all.find((x) => x.name === "VAT 5%")!.id;
    await saveTaxGroup(boss, { name: "VAT and duty", scope: "both", memberIds: [vat, five] });
    await saveTaxGroup(boss, { name: "VAT on duty", scope: "both", compound: true, memberIds: [five, vat] });
    const groups = await listTaxes(boss);
    const g1 = groups.find((x) => x.name === "VAT and duty")!, g2 = groups.find((x) => x.name === "VAT on duty")!;
    expect(Number(g1.rate)).toBe(20);
    expect(Number(g2.rate)).toBe(20.75);
    expect(g1.members).toEqual(["VAT 15%", "VAT 5%"]);
    expect((await taxBreakdown(boss, g1.id, "1000")).map((r) => r.amount)).toEqual(["150.00", "50.00"]);
    expect((await taxBreakdown(boss, g2.id, "1000")).map((r) => r.amount)).toEqual(["50.00", "157.50"]);
    await expect(saveTaxGroup(boss, { name: "One", scope: "both", memberIds: [vat] })).rejects.toThrow(/at least two/);
    await expect(saveTaxGroup(boss, { name: "Nested", scope: "both", memberIds: [g1.id, vat] })).rejects.toThrow(/another group/);
    await expect(saveTaxGroup(boss, { name: "Wrong side", scope: "purchase", memberIds: [vat, (await listTaxes(boss)).find((x) => x.name === "Super duty 25%")!.id] })).rejects.toThrow(/not used for that side/);
    await expect(saveTaxGroup(reader, { name: "x", scope: "both", memberIds: [vat, five] })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(saveTax(reader, { name: "x", rate: "1", scope: "both" })).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("partner ledger", () => {
  it("lists a customer's postings with a running balance", async () => {
    await post("2026-02-01", [{ a: "1100", d: "500.00", c: "0.00", party: cust }, { a: "4000", d: "0.00", c: "500.00" }]);
    await post("2026-02-10", [{ a: "1010", d: "200.00", c: "0.00" }, { a: "1100", d: "0.00", c: "200.00", party: cust }]);
    const l = await partnerLedger(boss, { partyId: cust });
    expect(l.rows.map((r) => r.balance)).toEqual(["500.00", "300.00"]);
    expect(l.closing).toBe("300.00");
    const later = await partnerLedger(boss, { partyId: cust, from: "2026-02-05" });
    expect(later.opening).toBe("500.00");
    expect(later.closing).toBe("300.00");
  });
});

describe("cash flow", () => {
  it("attributes cash to the other accounts and closes to the bank balance", async () => {
    await post("2026-03-01", [{ a: "1010", d: "1000.00", c: "0.00" }, { a: "4000", d: "0.00", c: "1000.00" }]);
    await post("2026-03-02", [{ a: "5700", d: "40.00", c: "0.00" }, { a: "1010", d: "0.00", c: "40.00" }]);
    const f = await cashFlow(boss, { from: "2026-03-01", to: "2026-03-31" });
    expect(f.opening).toBe("200.00");
    expect(f.inflow).toBe("1000.00");
    expect(f.outflow).toBe("40.00");
    expect(f.closing).toBe("1160.00");
    expect(Number(f.opening) + Number(f.inflow) - Number(f.outflow)).toBe(Number(f.closing));
  });
});

describe("budgets", () => {
  it("compares the budget with what happened, only for whole months", async () => {
    await setBudget(boss, { accountId: acc["4000"]!.id, fromMonth: "2026-03", toMonth: "2026-04", amount: "800" });
    const r = await budgetVsActual(boss, { from: "2026-03-01", to: "2026-04-30" });
    expect(r).toEqual([expect.objectContaining({ code: "4000", budget: "1600.00", actual: "1000.00", difference: "-600.00" })]);
    await expect(setBudget(boss, { accountId: acc["1010"]!.id, fromMonth: "2026-03", toMonth: "2026-03", amount: "1" })).rejects.toThrow(/income and expense/);
    await expect(setBudget(reader, { accountId: acc["4000"]!.id, fromMonth: "2026-03", toMonth: "2026-03", amount: "1" })).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("recurring entries", () => {
  it("creates one entry per missed month, as drafts unless set to post, and moves on", async () => {
    const lines = [{ accountId: acc["5700"]!.id, debit: "100", credit: "0" }, { accountId: acc["1010"]!.id, debit: "0", credit: "100" }];
    await expect(createRecurring(boss, { name: "Bad", journalId: bnk, outletId: hq, frequency: "monthly", firstDate: "2026-01-15", lines: [lines[0]!, { ...lines[1]!, credit: "99" }] })).rejects.toThrow(/equal/);
    await createRecurring(boss, { name: "Bank plan fee", journalId: bnk, outletId: hq, frequency: "monthly", firstDate: "2026-01-15", autoPost: true, lines });
    expect(await runRecurring(t, "2026-03-20")).toBe(3); // Jan, Feb, Mar
    expect(await runRecurring(t, "2026-03-20")).toBe(0);
    const [r] = await listRecurring(boss);
    expect(r).toMatchObject({ next_date: "2026-04-15", last_error: null });
    const moves = (await listMoves(boss, { pageSize: 100 })).rows.filter((m) => m.ref === "Bank plan fee");
    expect(moves).toHaveLength(3);
    expect(moves.every((m) => m.status === "posted")).toBe(true);
  });
});
